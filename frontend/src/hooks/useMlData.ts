import { useCallback, useEffect, useState } from 'react';
import {
  loadTankerList,
  loadVerifiedAlerts,
  loadWaterGrid,
} from '../services/mlData';
import {
  TankerPriorityItem,
  VerifiedAlert,
  WaterGridGeoJSON,
} from '../types/ml';

export interface MlDataState {
  alerts: VerifiedAlert[];
  waterGrid: WaterGridGeoJSON | null;
  tankers: TankerPriorityItem[];
  loading: boolean;
  error: string | null;
  reload: () => void;
}

export function useMlData(): MlDataState {
  const [alerts, setAlerts] = useState<VerifiedAlert[]>([]);
  const [waterGrid, setWaterGrid] = useState<WaterGridGeoJSON | null>(null);
  const [tankers, setTankers] = useState<TankerPriorityItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState<number>(0);

  const reload = useCallback(() => {
    setNonce((n) => n + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([loadVerifiedAlerts(), loadWaterGrid(), loadTankerList()])
      .then(([alertsData, waterData, tankerData]) => {
        if (cancelled) return;
        setAlerts(alertsData);
        setWaterGrid(waterData);
        setTankers(tankerData);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message =
          err instanceof Error
            ? err.message
            : 'Unable to load ML output files.';
        setError(message);
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [nonce]);

  return { alerts, waterGrid, tankers, loading, error, reload };
}
