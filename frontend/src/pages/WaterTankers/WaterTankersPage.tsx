import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  MapPin,
  RefreshCw,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { SkeletonCard, SkeletonTable } from '../../components/ui/Skeleton';
import { useAuth } from '../../contexts/AuthContext';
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
  const { user } = useAuth();
  const [sortKey, setSortKey] = useState<SortKey>('rank');
  const [sortDir, setSortDir] = useState<SortDir>('ascending');

  const reserveOptions = useMemo(
    () => (user?.reserve ? [user.reserve as ReserveName] : RESERVES),
    [user?.reserve]
  );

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
      return <ArrowUpDown size={14} strokeWidth={1.75} aria-hidden="true" style={{ opacity: 0.55 }} />;
    }
    return sortDir === 'ascending' ? (
      <ArrowUp size={14} strokeWidth={1.75} aria-hidden="true" />
    ) : (
      <ArrowDown size={14} strokeWidth={1.75} aria-hidden="true" />
    );
  };

  return (
    <div className="vd-page">
      <PageHeader
        title="Weekly Water Tanker Priority List"
        subtitle={`1 km grid cells ranked by predicted days to dry and water stress${waterWeek ? ` (${waterWeek})` : ''}. Click any cell to locate it on the map.`}
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <label htmlFor="tanker-reserve-select" className="vd-small-caps">
              Reserve
            </label>
            <select
              id="tanker-reserve-select"
              className="vd-select"
              value={reserve}
              onChange={(e) => onChangeReserve(e.target.value as ReserveName | '')}
            >
              <option value="">
                {user?.reserve ? `${user.reserve} (My Reserve)` : 'All Reserves'}
              </option>
              {reserveOptions.map((res) => (
                <option key={res} value={res}>
                  {res}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {loading && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '16px' }}>
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
            <SkeletonCard lines={3} />
          </div>
          <div className="vd-surface" style={{ padding: '16px' }}>
            <SkeletonTable rows={6} cols={6} label="Loading weekly water tanker priority list" />
          </div>
        </div>
      )}

      {!loading && error && (
        <div
          role="alert"
          className="vd-surface"
          style={{
            padding: '16px',
            borderColor: 'var(--rose-danger)',
            background: 'var(--rose-tint)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--text-main)' }}>
            <AlertTriangle size={16} strokeWidth={1.75} color="var(--rose-danger)" aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button type="button" onClick={onRetry} className="vd-btn vd-btn-secondary">
            <RefreshCw size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Priority Countdown Cards */}
      {!loading && !error && sortedRows.length > 0 && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: '16px',
          }}
        >
          {sortedRows.slice(0, 4).map((item) => {
            const stressColor = getWaterStressColor(item.stress_0_1);
            return (
              <button
                key={item.cell_id}
                type="button"
                onClick={() => onSelectCell(item.cell_id)}
                className="vd-surface"
                style={{
                  textAlign: 'left',
                  padding: '16px 20px',
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  <span className="vd-mono" style={{ fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: stressColor }} />
                    #{item.rank} · {item.cell_id}
                  </span>
                  <span>{item.reserve}</span>
                </div>
                <div style={{ fontSize: '1.6rem', fontWeight: 700, fontVariantNumeric: 'tabular-nums', color: 'var(--text-main)', lineHeight: 1.15 }}>
                  {item.days_to_dry !== null ? `${item.days_to_dry} days to dry` : formatDaysToDry(item.days_to_dry)}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  Stress {Math.round(item.stress_0_1 * 100)}% · View cell on map
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Priority Table */}
      {!loading && !error && (
        <div className="vd-surface" style={{ padding: '16px' }}>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tanker-table-caption"
            className="table-wrapper"
          >
            <table className="vd-table">
              <caption
                id="tanker-table-caption"
                style={{
                  textAlign: 'left',
                  fontWeight: 600,
                  fontSize: '0.92rem',
                  color: 'var(--text-main)',
                  marginBottom: '12px',
                }}
              >
                Water Tanker Dispatch Priorities{reserve ? ` — ${reserve}` : ''} ({sortedRows.length} cells)
              </caption>
              <thead>
                <tr>
                  <th scope="col" className="vd-num" aria-sort={sortKey === 'rank' ? sortDir : undefined}>
                    <button type="button" aria-description="Sortable" onClick={() => toggleSort('rank')}>
                      Rank {renderSortIcon('rank')}
                    </button>
                  </th>
                  <th scope="col">Cell ID (1 km)</th>
                  <th scope="col">Reserve</th>
                  <th scope="col" className="vd-num" aria-sort={sortKey === 'days_to_dry' ? sortDir : undefined}>
                    <button type="button" aria-description="Sortable" onClick={() => toggleSort('days_to_dry')}>
                      Days to Dry {renderSortIcon('days_to_dry')}
                    </button>
                  </th>
                  <th scope="col" className="vd-num" aria-sort={sortKey === 'stress_0_1' ? sortDir : undefined}>
                    <button type="button" aria-description="Sortable" onClick={() => toggleSort('stress_0_1')}>
                      Stress Index {renderSortIcon('stress_0_1')}
                    </button>
                  </th>
                  <th scope="col">Urgency</th>
                  <th scope="col">Map</th>
                </tr>
              </thead>
              <tbody>
                {sortedRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ padding: '20px 12px', color: 'var(--text-muted)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
                        <span>No tanker priority cells found for {reserve || 'the selected reserve'}.</span>
                        {reserve && (
                          <button type="button" onClick={() => onChangeReserve('')} className="vd-btn vd-btn-secondary">
                            Show all reserves
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ) : (
                  sortedRows.map((row) => {
                    const isUrgent = row.days_to_dry !== null && row.days_to_dry <= 14;
                    const isWatch = row.days_to_dry !== null && row.days_to_dry > 14 && row.days_to_dry <= 30;
                    return (
                      <tr
                        key={row.cell_id}
                        onClick={() => onSelectCell(row.cell_id)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td data-label="Rank" className="vd-num vd-mono" style={{ fontWeight: 600 }}>
                          #{row.rank}
                        </td>
                        <td data-label="Cell ID" className="vd-mono" style={{ fontWeight: 500, color: 'var(--cyan-ai)' }}>
                          {row.cell_id}
                        </td>
                        <td data-label="Reserve">{row.reserve}</td>
                        <td
                          data-label="Days to Dry"
                          className="vd-num"
                          style={{
                            fontWeight: 600,
                            color: isUrgent ? 'var(--rose-danger)' : 'var(--text-main)',
                          }}
                        >
                          {formatDaysToDry(row.days_to_dry)}
                        </td>
                        <td data-label="Stress Index" className="vd-num vd-mono">
                          {row.stress_0_1.toFixed(2)}
                        </td>
                        <td data-label="Urgency">
                          <StatusDot
                            label={isUrgent ? 'Critical' : isWatch ? 'Watch' : 'Normal'}
                            tone={isUrgent ? 'fire' : isWatch ? 'warning' : 'water'}
                          />
                        </td>
                        <td data-label="Map">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectCell(row.cell_id);
                            }}
                            className="vd-btn vd-btn-secondary"
                            style={{ minHeight: '30px', padding: '0 10px', fontSize: '0.78rem' }}
                          >
                            <MapPin size={14} strokeWidth={1.75} aria-hidden="true" />
                            <span>View on map</span>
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
