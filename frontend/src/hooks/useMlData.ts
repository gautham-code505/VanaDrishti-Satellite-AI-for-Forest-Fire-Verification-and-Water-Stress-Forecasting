import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  loadMlStatus,
  loadTankerList,
  loadVerifiedAlerts,
  loadWaterGrid,
} from '../services/mlData';
import {
  AlertLabel,
  MlStatusResponse,
  ReserveName,
  TankerPriorityItem,
  VerifiedAlert,
  WaterGridGeoJSON,
} from '../types/ml';

export type AlertYearFilter =
  | '2025'
  | '2024'
  | '2023'
  | '2022'
  | '2021'
  | '2020'
  | '2019'
  | 'all';

export type AlertLabelFilter = 'all' | AlertLabel;

export interface MlDataState {
  status: MlStatusResponse | null;
  statusLoading: boolean;
  statusError: string | null;
  hasMockData: boolean;
  hasMissingData: boolean;
  waterWeek: string | null;
  reloadStatus: () => void;

  /** Unfiltered alerts for the selected season (used for verified counts & latest verified bell list). */
  seasonAlerts: VerifiedAlert[];
  /** Alerts filtered by both season and label filter (shown on map & alert stream). */
  alerts: VerifiedAlert[];
  alertsLoading: boolean;
  alertsError: string | null;
  alertYear: AlertYearFilter;
  setAlertYear: (year: AlertYearFilter) => void;
  alertLabel: AlertLabelFilter;
  setAlertLabel: (label: AlertLabelFilter) => void;
  reloadAlerts: () => void;

  waterGrid: WaterGridGeoJSON | null;
  waterLoading: boolean;
  waterError: string | null;
  reloadWater: () => void;

  tankers: TankerPriorityItem[];
  tankersLoading: boolean;
  tankersError: string | null;
  tankerReserve: ReserveName | '';
  setTankerReserve: (reserve: ReserveName | '') => void;
  reloadTankers: () => void;
}

export function useMlData(): MlDataState {
  const [status, setStatus] = useState<MlStatusResponse | null>(null);
  const [statusLoading, setStatusLoading] = useState<boolean>(true);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusNonce, setStatusNonce] = useState<number>(0);

  const [alertYear, setAlertYear] = useState<AlertYearFilter>('2025');
  const [alertLabel, setAlertLabel] = useState<AlertLabelFilter>('all');
  const [seasonAlerts, setSeasonAlerts] = useState<VerifiedAlert[]>([]);
  const [alertsLoading, setAlertsLoading] = useState<boolean>(true);
  const [alertsError, setAlertsError] = useState<string | null>(null);
  const [alertsNonce, setAlertsNonce] = useState<number>(0);

  const [waterGrid, setWaterGrid] = useState<WaterGridGeoJSON | null>(null);
  const [waterLoading, setWaterLoading] = useState<boolean>(true);
  const [waterError, setWaterError] = useState<string | null>(null);
  const [waterNonce, setWaterNonce] = useState<number>(0);

  const [tankerReserve, setTankerReserve] = useState<ReserveName | ''>('');
  const [tankers, setTankers] = useState<TankerPriorityItem[]>([]);
  const [tankersLoading, setTankersLoading] = useState<boolean>(true);
  const [tankersError, setTankersError] = useState<string | null>(null);
  const [tankersNonce, setTankersNonce] = useState<number>(0);

  const reloadStatus = useCallback(() => setStatusNonce((n) => n + 1), []);
  const reloadAlerts = useCallback(() => setAlertsNonce((n) => n + 1), []);
  const reloadWater = useCallback(() => setWaterNonce((n) => n + 1), []);
  const reloadTankers = useCallback(() => setTankersNonce((n) => n + 1), []);

  useEffect(() => {
    let cancelled = false;
    setStatusLoading(true);
    setStatusError(null);
    loadMlStatus()
      .then((data) => {
        if (cancelled) return;
        setStatus(data);
        setStatusLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setStatusError(err instanceof Error ? err.message : 'Unable to load ML status.');
        setStatusLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [statusNonce]);

  useEffect(() => {
    let cancelled = false;
    setAlertsLoading(true);
    setAlertsError(null);

    const from = alertYear === 'all' ? undefined : `${alertYear}-01-01`;
    const to = alertYear === 'all' || alertYear === '2025' ? undefined : `${alertYear}-12-31`;

    // Fetch season alerts without label so verified totals remain accurate across label filters.
    loadVerifiedAlerts({ from, to })
      .then((data) => {
        if (cancelled) return;
        setSeasonAlerts(data);
        setAlertsLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setAlertsError(err instanceof Error ? err.message : 'Unable to load verified alerts.');
        setAlertsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [alertYear, alertsNonce]);

  const alerts = useMemo(
    () =>
      alertLabel === 'all'
        ? seasonAlerts
        : seasonAlerts.filter((a) => a.label === alertLabel),
    [seasonAlerts, alertLabel]
  );

  useEffect(() => {
    let cancelled = false;
    setWaterLoading(true);
    setWaterError(null);
    loadWaterGrid()
      .then((data) => {
        if (cancelled) return;
        setWaterGrid(data);
        setWaterLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setWaterError(err instanceof Error ? err.message : 'Unable to load water grid.');
        setWaterLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [waterNonce]);

  useEffect(() => {
    let cancelled = false;
    setTankersLoading(true);
    setTankersError(null);
    loadTankerList(tankerReserve ? { reserve: tankerReserve } : undefined)
      .then((data) => {
        if (cancelled) return;
        setTankers(data);
        setTankersLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setTankersError(err instanceof Error ? err.message : 'Unable to load tanker priority list.');
        setTankersLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [tankerReserve, tankersNonce]);

  const hasMockData = useMemo(() => {
    if (!status) return false;
    return (
      status['alerts_verified.json']?.source === 'mock' ||
      status['water_grid.geojson']?.source === 'mock' ||
      status['tanker_list.json']?.source === 'mock'
    );
  }, [status]);

  const hasMissingData = useMemo(() => {
    if (!status) return false;
    return (
      status['alerts_verified.json']?.source === 'missing' ||
      status['water_grid.geojson']?.source === 'missing' ||
      status['tanker_list.json']?.source === 'missing'
    );
  }, [status]);

  const waterWeek = useMemo(() => {
    if (status?.water_week) return status.water_week;
    const first = waterGrid?.features?.[0]?.properties?.week;
    return first ?? null;
  }, [status, waterGrid]);

  return {
    status,
    statusLoading,
    statusError,
    hasMockData,
    hasMissingData,
    waterWeek,
    reloadStatus,
    seasonAlerts,
    alerts,
    alertsLoading,
    alertsError,
    alertYear,
    setAlertYear,
    alertLabel,
    setAlertLabel,
    reloadAlerts,
    waterGrid,
    waterLoading,
    waterError,
    reloadWater,
    tankers,
    tankersLoading,
    tankersError,
    tankerReserve,
    setTankerReserve,
    reloadTankers,
  };
}
