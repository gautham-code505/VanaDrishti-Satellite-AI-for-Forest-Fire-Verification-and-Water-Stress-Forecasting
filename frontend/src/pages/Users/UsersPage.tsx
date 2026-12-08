import React, { FormEvent, useEffect, useState } from 'react';
import { AlertTriangle, UserPlus, Users } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { listBeats } from '../../services/patrolService';
import { createUser, listUsers, updateUser } from '../../services/usersService';
import { User } from '../../types/auth';
import { Beat } from '../../types/patrol';

export const UsersPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [beats, setBeats] = useState<Beat[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [creating, setCreating] = useState<boolean>(false);

  const [roleChoice, setRoleChoice] = useState<'RANGE_OFFICER' | 'FIELD_STAFF' | 'VIEWER'>('RANGE_OFFICER');

  const refresh = () => {
    setLoading(true);
    setError(null);
    Promise.all([listUsers(), listBeats()])
      .then(([uList, bList]) => {
        setUsers(uList);
        setBeats(bList);
        setLoading(false);
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : 'Unable to load reserve users.');
        setLoading(false);
      });
  };

  useEffect(() => {
    refresh();
  }, []);

  const handleCreate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const fd = new FormData(formEl);
    setCreating(true);
    setFormError(null);
    try {
      await createUser({
        username: String(fd.get('username')).trim().toLowerCase(),
        displayName: String(fd.get('displayName')).trim(),
        password: String(fd.get('password')),
        role: roleChoice,
        rangeName: roleChoice === 'VIEWER' ? undefined : String(fd.get('rangeName') || '').trim(),
        beatId: roleChoice === 'FIELD_STAFF' ? String(fd.get('beatId') || '').trim() : undefined,
      });
      formEl.reset();
      refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to create user.');
    } finally {
      setCreating(false);
    }
  };

  const toggleActive = async (target: User) => {
    setError(null);
    try {
      const updated = await updateUser(target.id, { active: !target.active });
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <div className="glass-panel" style={{ padding: '20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
        <Users size={24} color="var(--emerald-primary)" />
        <div>
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0 }}>
            Reserve Users ({currentUser?.reserve ?? 'Reserve'})
          </h2>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
            Create Range Officers, Field Staff, or Viewers within your reserve and manage access
          </p>
        </div>
      </div>

      {error && (
        <div role="alert" className="glass-panel" style={{ padding: '12px 16px', borderColor: 'var(--rose-danger)', background: 'var(--rose-glow)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={16} color="var(--rose-danger)" />
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '20px', alignItems: 'start' }}>
        {/* Create User Form */}
        <form onSubmit={handleCreate} className="glass-panel" style={{ padding: '20px', display: 'grid', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <UserPlus size={18} color="var(--emerald-primary)" />
            <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>Create Account</h3>
          </div>

          <label style={{ fontSize: '0.76rem', fontWeight: 700 }}>
            Username
            <input name="username" required pattern="^[a-z0-9._-]+$" placeholder="e.g. rfo.kargudi" style={{ width: '100%', marginTop: '4px' }} />
          </label>

          <label style={{ fontSize: '0.76rem', fontWeight: 700 }}>
            Display Name
            <input name="displayName" required placeholder="e.g. RFO, Kargudi Range" style={{ width: '100%', marginTop: '4px' }} />
          </label>

          <label style={{ fontSize: '0.76rem', fontWeight: 700 }}>
            Role
            <select
              name="role"
              value={roleChoice}
              onChange={(e) => setRoleChoice(e.target.value as 'RANGE_OFFICER' | 'FIELD_STAFF' | 'VIEWER')}
              style={{ width: '100%', marginTop: '4px' }}
            >
              <option value="RANGE_OFFICER">RANGE_OFFICER</option>
              <option value="FIELD_STAFF">FIELD_STAFF</option>
              <option value="VIEWER">VIEWER</option>
            </select>
          </label>

          {roleChoice !== 'VIEWER' && (
            <label style={{ fontSize: '0.76rem', fontWeight: 700 }}>
              Range Name
              <input name="rangeName" required placeholder="e.g. Masinagudi Range" style={{ width: '100%', marginTop: '4px' }} />
            </label>
          )}

          {roleChoice === 'FIELD_STAFF' && (
            <label style={{ fontSize: '0.76rem', fontWeight: 700 }}>
              Beat
              <select name="beatId" required style={{ width: '100%', marginTop: '4px' }}>
                <option value="">Select beat</option>
                {beats.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.id} · {b.name} ({b.sector})
                  </option>
                ))}
              </select>
            </label>
          )}

          <label style={{ fontSize: '0.76rem', fontWeight: 700 }}>
            Password (min 10 characters)
            <input name="password" type="password" required minLength={10} style={{ width: '100%', marginTop: '4px' }} />
          </label>

          {formError && (
            <div role="alert" style={{ padding: '8px 10px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-glow)', border: '1px solid var(--rose-danger)', fontSize: '0.8rem' }}>
              {formError}
            </div>
          )}

          <button type="submit" disabled={creating} className="btn-primary">
            {creating ? 'Creating...' : 'Create User'}
          </button>
        </form>

        {/* Users Table */}
        <section className="glass-panel" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '1rem', fontWeight: 700, margin: '0 0 12px' }}>Accounts ({users.length})</h3>
          {loading ? (
            <progress aria-label="Loading users" />
          ) : (
            <div className="table-wrapper">
              <table className="tanker-table">
                <thead>
                  <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
                    <th scope="col" style={{ padding: '8px 10px' }}>User</th>
                    <th scope="col" style={{ padding: '8px 10px' }}>Role</th>
                    <th scope="col" style={{ padding: '8px 10px' }}>Range / Beat</th>
                    <th scope="col" style={{ padding: '8px 10px' }}>Status</th>
                    <th scope="col" style={{ padding: '8px 10px' }}>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} style={{ borderBottom: '1px solid var(--border-glass)' }}>
                        <td data-label="User" style={{ padding: '10px' }}>
                          <div style={{ fontWeight: 700 }}>{u.displayName}</div>
                          <div style={{ fontSize: '0.72rem', fontFamily: 'var(--font-mono)', color: 'var(--text-dim)' }}>{u.username}</div>
                        </td>
                        <td data-label="Role" style={{ padding: '10px' }}>{u.role}</td>
                        <td data-label="Area" style={{ padding: '10px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          {[u.rangeName, u.beatId].filter(Boolean).join(' · ') || 'Reserve-wide'}
                        </td>
                        <td data-label="Status" style={{ padding: '10px' }}>
                          <span className={u.active ? 'badge badge-safe' : 'badge badge-neutral'}>
                            {u.active ? 'Active' : 'Inactive'}
                          </span>
                        </td>
                        <td data-label="Action" style={{ padding: '10px' }}>
                          <button
                            type="button"
                            disabled={isSelf}
                            title={isSelf ? 'Cannot deactivate your own account' : undefined}
                            onClick={() => toggleActive(u)}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid var(--border-glass)',
                              background: 'var(--bg-surface)',
                              color: u.active ? 'var(--rose-danger)' : 'var(--emerald-primary)',
                              fontWeight: 700,
                              fontSize: '0.74rem',
                              cursor: isSelf ? 'not-allowed' : 'pointer',
                              opacity: isSelf ? 0.5 : 1,
                            }}
                          >
                            {u.active ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
