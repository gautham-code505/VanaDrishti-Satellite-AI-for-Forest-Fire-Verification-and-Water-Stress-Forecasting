import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { Role } from '../types/auth';
import type { ModuleInfo } from '../types/events';
import { fetchModules } from '../services/eventsService';
import { useAuth } from './AuthContext';

interface ModulesContextValue {
  modules: ModuleInfo[];
  loading: boolean;
  hasModule: (moduleId: string) => boolean;
  hasLayer: (layerId: string) => boolean;
  hasWidget: (widgetId: string) => boolean;
  hasWidgetForRole: (widgetId: string, role: Role | null) => boolean;
}

const ModulesContext = createContext<ModulesContextValue>({
  modules: [],
  loading: false,
  hasModule: () => true,
  hasLayer: () => true,
  hasWidget: () => true,
  hasWidgetForRole: () => true,
});

export const ModulesProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, accessToken } = useAuth();
  const [modules, setModules] = useState<ModuleInfo[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const authKey = user ? `${user.id}:${accessToken ?? ''}` : null;

  useEffect(() => {
    if (!authKey) {
      setModules([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetchModules()
      .then((list) => {
        if (!cancelled) setModules(list);
      })
      .catch(() => {
        if (!cancelled) setModules([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [authKey]);

  const value = useMemo<ModulesContextValue>(() => {
    const moduleIds = new Set(modules.map((m) => m.id));
    const layerIds = new Set(modules.flatMap((m) => m.layers.map((l) => l.id)));
    const widgets = modules.flatMap((m) => m.widgets);
    const widgetIds = new Set(widgets.map((w) => w.id));

    return {
      modules,
      loading,
      hasModule: (id) => (loading ? false : moduleIds.has(id)),
      hasLayer: (id) => (loading ? false : layerIds.has(id)),
      hasWidget: (id) => (loading ? false : widgetIds.has(id)),
      hasWidgetForRole: (id, role) =>
        loading || !role
          ? false
          : widgets.some((w) => w.id === id && w.roles.includes(role)),
    };
  }, [modules, loading]);

  return <ModulesContext.Provider value={value}>{children}</ModulesContext.Provider>;
};

export function useModules(): ModulesContextValue {
  return useContext(ModulesContext);
}
