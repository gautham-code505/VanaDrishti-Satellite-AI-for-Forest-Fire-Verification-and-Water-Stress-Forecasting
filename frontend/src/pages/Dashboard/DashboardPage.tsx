import React, { useState, useEffect } from 'react';
import { Flame, ShieldAlert, Radio, Wind, Truck, BrainCircuit, Route } from 'lucide-react';
import { listPatrols } from '../../services/patrolService';
import { MOCK_INCIDENTS, fetchIncidents } from '../../services/incidentService';
import { EmergencyIncident } from '../../types/incident';
import { MetricCard } from '../../components/cards/MetricCard';
import { AIRiskExplainer } from '../../components/ai/AIRiskExplainer';
import { TacticalMap } from '../../components/maps/TacticalMap';
import { IncidentTable } from '../../components/incidents/IncidentTable';
import { AIDailyBrief } from '../../components/ai/AIDailyBrief';
import { DailyBrief } from '../../types/dailyBrief';
import { FALLBACK_DAILY_BRIEF, fetchDailyBrief } from '../../services/dailyBriefService';

export const DashboardPage: React.FC = () => {
  const [incidentsList, setIncidentsList] = useState<EmergencyIncident[]>(MOCK_INCIDENTS);
  const [selectedIncident, setSelectedIncident] = useState<EmergencyIncident>(MOCK_INCIDENTS[0]);
  const [dailyBrief, setDailyBrief] = useState<DailyBrief>(FALLBACK_DAILY_BRIEF);
  const [activePatrols, setActivePatrols] = useState(0);

  useEffect(() => {
    fetchIncidents().then((data) => {
      setIncidentsList(data);
      if (data.length > 0) {
        const found = data.find(i => i.id === selectedIncident.id);
        setSelectedIncident(found || data[0]);
      }
    });
    fetchDailyBrief().then(setDailyBrief);
    listPatrols().then(data => setActivePatrols(data.filter(patrol => patrol.status === 'ACTIVE').length)).catch(() => undefined);
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      <AIDailyBrief brief={dailyBrief} />
      {/* Top Metric Telemetry Row */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: '16px',
      }}>
        <MetricCard
          title="Active Patrols"
          value={`${activePatrols} TEAMS`}
          subtitle="Beat coverage and route status"
          icon={Route}
          trend="Patrol Management"
          trendType="positive"
          accentColor="var(--emerald-primary)"
        />
        <MetricCard
          title="Active Wildfires"
          value={`${incidentsList.filter(i => i.status !== 'RESOLVED' && i.status !== 'CONTAINED').length} SITES`}
          subtitle="1 Critical • 1 Warning • 1 Watch"
          icon={Flame}
          trend="+1 High Severity"
          trendType="negative"
          accentColor="var(--rose-danger)"
        />
        <MetricCard
          title="Avg AI Fire Spread Index"
          value="68 / 100"
          subtitle="Calculated via Neural Wind Grid"
          icon={BrainCircuit}
          trend="Extreme Drought"
          trendType="negative"
          accentColor="var(--cyan-ai)"
        />
        <MetricCard
          title="Aerial & Ground Dispatches"
          value="7 UNITS"
          subtitle="1 Aerial Tanker • 18 Hotshots"
          icon={Truck}
          trend="All EN-ROUTE"
          trendType="positive"
          accentColor="var(--emerald-primary)"
        />
        <MetricCard
          title="Environmental Risk"
          value="38.5°C"
          subtitle="12% Humidity • 42km/h SSW"
          icon={Wind}
          trend="High Wind Vector"
          trendType="negative"
          accentColor="var(--amber-warning)"
        />
      </div>

      {/* Main Command Workspace Grid (Map + AI Intelligence Card) */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: '1.2fr 0.8fr',
        gap: '20px',
      }}>
        {/* Left Column: Interactive GIS Tactical Map */}
        <TacticalMap
          incidents={incidentsList}
          onSelectIncident={setSelectedIncident}
          selectedIncidentId={selectedIncident.id}
        />

        {/* Right Column: AI Risk Decision Explainer */}
        <AIRiskExplainer incident={selectedIncident} />
      </div>

      {/* Live Incident Data Stream Table */}
      <IncidentTable
        incidents={incidentsList}
        selectedIncidentId={selectedIncident.id}
        onSelectIncident={setSelectedIncident}
      />
    </div>
  );
};
