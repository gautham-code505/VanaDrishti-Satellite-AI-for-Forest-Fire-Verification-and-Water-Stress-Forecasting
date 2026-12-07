import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Droplets,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { ReserveName, TankerPriorityItem } from '../../types/ml';
import {
  RESERVES,
  formatDaysToDry,
  getWaterStressColor,
} from '../../utils/mlFormatting';

interface WaterTankersPageProps {
  tankers: TankerPriorityItem[];
  reserve: ReserveName | '';
  onChangeReserve: (reserve: ReserveName | '') => void;
  waterWeek: string | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelectCell: (cellId: string) => void;
}

type SortKey = 'rank' | 'days_to_dry' | 'stress_0_1';
type SortDir = 'ascending' | 'descending';

export const WaterTankersPage: React.FC<WaterTankersPageProps> = ({
  tankers,
  reserve,
  onChangeReserve,
  waterWeek,
  loading,
  error,
  onRetry,
  onSelectCell,
}) => {
  const [sortKey, setSortKey] = useState<SortKey>('rank');
  const [sortDir, setSortDir] = useState<SortDir>('ascending');

  const sortedRows = useMemo(() => {
    const factor = sortDir === 'ascending' ? 1 : -1;
    return [...tankers].sort((a, b) => {
      if (sortKey === 'days_to_dry') {
        const av = a.days_to_dry ?? Number.POSITIVE_INFINITY;
        const bv = b.days_to_dry ?? Number.POSITIVE_INFINITY;
        return factor * (av - bv);
      }
      return factor * (a[sortKey] - b[sortKey]);
    });
  }, [tankers, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'ascending' ? 'descending' : 'ascending'));
    } else {
      setSortKey(key);
      setSortDir('ascending');
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown size={13} aria-hidden="true" style={{ opacity: 0.5 }} />;
    }
    return sortDir === 'ascending' ? (
      <ArrowUp size={13} aria-hidden="true" />
    ) : (
      <ArrowDown size={13} aria-hidden="true" />
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header Panel */}
      <div
        className="glass-panel"
        style={{
          padding: '20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '16px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Droplets size={26} color="var(--cyan-ai)" aria-hidden="true" />
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <h1 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
                Weekly Water Tanker Priority List
              </h1>
              {waterWeek && (
                <span className="badge badge-ai" style={{ fontSize: '0.7rem' }}>
                  Forecast for {waterWeek}
                </span>
              )}
            </div>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: 0 }}>
              1 km grid cells ranked by predicted days to dry &amp; water stress (click a row to highlight on map)
            </p>
          </div>
        </div>

        {/* Reserve Dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <label
            htmlFor="tanker-reserve-select"
            style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)' }}
          >
            Reserve
          </label>
          <select
            id="tanker-reserve-select"
            className="vd-select"
            value={reserve}
            onChange={(e) => onChangeReserve(e.target.value as ReserveName | '')}
          >
            <option value="">All Reserves</option>
            {RESERVES.map((res) => (
              <option key={res} value={res}>
                {res}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <div
          className="glass-panel"
          style={{
            padding: '28px',
            display: 'flex',
            alignItems: 'center',
            gap: '14px',
            color: 'var(--text-muted)',
          }}
        >
          <progress aria-label="Loading weekly water tanker priority list" />
          <span>Loading weekly water tanker priority list...</span>
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div
          role="alert"
          className="glass-panel"
          style={{
            padding: '20px',
            border: '1px solid var(--rose-danger)',
            background: 'rgba(239, 68, 68, 0.12)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', color: 'var(--text-main)' }}>
            <AlertTriangle size={20} color="var(--rose-danger)" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={onRetry}
            style={{
              minHeight: '32px',
              padding: '6px 14px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid rgba(239, 68, 68, 0.5)',
              background: 'rgba(239, 68, 68, 0.25)',
              color: '#fff',
              fontWeight: 700,
              fontSize: '0.8rem',
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
            }}
          >
            <RefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Priority Table */}
      {!loading && !error && (
        <div className="glass-panel" style={{ padding: '20px' }}>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tanker-table-caption"
            className="table-wrapper"
          >
            <table className="tanker-table">
              <caption
                id="tanker-table-caption"
                style={{
                  textAlign: 'left',
                  fontWeight: 700,
                  fontSize: '0.95rem',
                  color: 'var(--text-main)',
                  marginBottom: '12px',
                }}
              >
                Water Tanker Dispatch Priorities{reserve ? ` — ${reserve}` : ''} ({sortedRows.length} cells)
              </caption>
              <thead>
                <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
                  <th
                    scope="col"
                    aria-sort={sortKey === 'rank' ? sortDir : undefined}
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => toggleSort('rank')}
                    >
                      Rank {renderSortIcon('rank')}
                    </button>
                  </th>
                  <th scope="col" style={{ padding: '10px 12px', fontWeight: 700 }}>
                    Cell ID (1 km)
                  </th>
                  <th scope="col" style={{ padding: '10px 12px', fontWeight: 700 }}>
                    Reserve
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === 'days_to_dry' ? sortDir : undefined}
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => toggleSort('days_to_dry')}
                    >
                      Days to Dry {renderSortIcon('days_to_dry')}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={sortKey === 'stress_0_1' ? sortDir : undefined}
                  >
                    <button
                      type="button"
                      aria-description="Sortable"
                      onClick={() => toggleSort('stress_0_1')}
                    >
                      Stress Index {renderSortIcon('stress_0_1')}
                    </button>
                  </th>
                  <th scope="col" style={{ padding: '10px 12px', fontWeight: 700 }}>
                    Map
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ padding: '18px 12px', color: 'var(--text-muted)' }}>
                      No tanker priority cells found for {reserve || 'the selected filter'}.
                    </td>
                  </tr>
                ) : (
                  sortedRows.map((row) => {
                    const stressColor = getWaterStressColor(row.stress_0_1);
                    const stressPct = Math.round(row.stress_0_1 * 100);
                    return (
                      <tr
                        key={row.cell_id}
                        onClick={() => onSelectCell(row.cell_id)}
                        style={{
                          borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
                          cursor: 'pointer',
                          transition: 'var(--transition-fast)',
                        }}
                      >
                        <td data-label="Rank" style={{ padding: '12px', fontWeight: 800, fontFamily: 'var(--font-mono)' }}>
                          #{row.rank}
                        </td>
                        <td data-label="Cell ID" style={{ padding: '12px', fontFamily: 'var(--font-mono)', fontWeight: 700, color: 'var(--cyan-ai)' }}>
                          {row.cell_id}
                        </td>
                        <td data-label="Reserve" style={{ padding: '12px', color: 'var(--text-main)' }}>
                          {row.reserve}
                        </td>
                        <td data-label="Days to Dry" style={{ padding: '12px', fontWeight: 700, color: row.days_to_dry !== null && row.days_to_dry <= 10 ? 'var(--rose-danger)' : 'var(--text-main)' }}>
                          {formatDaysToDry(row.days_to_dry)}
                        </td>
                        <td data-label="Stress Index" style={{ padding: '12px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <div
                              style={{
                                width: '90px',
                                height: '8px',
                                borderRadius: '9999px',
                                background: 'rgba(255, 255, 255, 0.08)',
                                overflow: 'hidden',
                              }}
                            >
                              <div
                                style={{
                                  width: `${stressPct}%`,
                                  height: '100%',
                                  background: stressColor,
                                }}
                              />
                            </div>
                            <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700, color: stressColor }}>
                              {row.stress_0_1.toFixed(2)}
                            </span>
                          </div>
                        </td>
                        <td data-label="Map" style={{ padding: '12px' }}>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectCell(row.cell_id);
                            }}
                            style={{
                              minHeight: '28px',
                              padding: '4px 10px',
                              borderRadius: 'var(--radius-sm)',
                              border: '1px solid rgba(16, 185, 129, 0.4)',
                              background: 'rgba(16, 185, 129, 0.14)',
                              color: 'var(--emerald-primary)',
                              fontSize: '0.75rem',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                            }}
                          >
                            <MapPin size={13} aria-hidden="true" />
                            <span>Highlight Cell</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
