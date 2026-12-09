import React, { FormEvent, useEffect, useState } from 'react';
import { AlertTriangle, UserPlus } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { SkeletonTable } from '../../components/ui/Skeleton';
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
  const [recentUserId, setRecentUserId] = useState<string | null>(null);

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
      const created = await createUser({
        username: String(fd.get('username')).trim().toLowerCase(),
        displayName: String(fd.get('displayName')).trim(),
        password: String(fd.get('password')),
        role: roleChoice,
        rangeName: roleChoice === 'VIEWER' ? undefined : String(fd.get('rangeName') || '').trim(),
        beatId: roleChoice === 'FIELD_STAFF' ? String(fd.get('beatId') || '').trim() : undefined,
      });
      setRecentUserId(created.id);
      window.setTimeout(() => setRecentUserId(null), 1100);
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
    <div className="vd-page">
      <PageHeader
        title={`Reserve Users (${currentUser?.reserve ?? 'Reserve'})`}
        subtitle="Create Range Officers, Field Staff, or Viewers within your reserve and manage access."
      />

      {error && (
        <div role="alert" className="vd-surface" style={{ padding: '12px 16px', borderColor: 'var(--rose-danger)', background: 'var(--rose-tint)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <AlertTriangle size={16} strokeWidth={1.75} color="var(--rose-danger)" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '24px', alignItems: 'start' }}>
        {/* Create User Form */}
        <form onSubmit={handleCreate} className="vd-surface" style={{ padding: '20px', display: 'grid', gap: '12px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>Create Account</h3>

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
            <div role="alert" style={{ padding: '8px 10px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-tint)', border: '1px solid var(--rose-danger)', fontSize: '0.82rem' }}>
              {formError}
            </div>
          )}

          <button type="submit" disabled={creating} className="vd-btn vd-btn-primary">
            <UserPlus size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{creating ? 'Creating...' : 'Create User'}</span>
          </button>
        </form>

        {/* Users Table */}
        <section className="vd-surface" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: '0 0 12px' }}>Accounts ({users.length})</h3>
          {loading ? (
            <SkeletonTable rows={4} cols={5} label="Loading users" />
          ) : users.length === 0 ? (
            <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
              No reserve accounts listed yet. Create a Range Officer, Field Staff, or Viewer account using the form.
            </p>
          ) : (
            <div className="table-wrapper">
              <table className="vd-table">
                <thead>
                  <tr>
                    <th scope="col">User</th>
                    <th scope="col">Role</th>
                    <th scope="col">Range / Beat</th>
                    <th scope="col">Status</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => {
                    const isSelf = u.id === currentUser?.id;
                    return (
                      <tr key={u.id} className={recentUserId === u.id ? 'vd-row-new' : undefined}>
                        <td data-label="User">
                          <div style={{ fontWeight: 600 }}>{u.displayName}</div>
                          <div className="vd-mono" style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>{u.username}</div>
                        </td>
                        <td data-label="Role" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{u.role}</td>
                        <td data-label="Area" style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {[u.rangeName, u.beatId].filter(Boolean).join(' · ') || 'Reserve-wide'}
                        </td>
                        <td data-label="Status">
                          <StatusDot
                            label={u.active ? 'Active' : 'Inactive'}
                            tone={u.active ? 'forest' : 'neutral'}
                          />
                        </td>
                        <td data-label="Action">
                          <button
                            type="button"
                            disabled={isSelf}
                            title={isSelf ? 'Cannot deactivate your own account' : undefined}
                            onClick={() => toggleActive(u)}
                            className={u.active ? 'vd-btn vd-btn-destructive' : 'vd-btn vd-btn-secondary'}
                            style={{ minHeight: '32px', padding: '0 10px', fontSize: '0.78rem' }}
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
