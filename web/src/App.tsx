import { useState } from "react";
import { AppDataProvider, useAppData } from "./data/AppData";
import { GeolocationProvider } from "./hooks/useGeolocation";
import { BottomNav, type Tab } from "./components/BottomNav";
import { ArrivalsScreen } from "./screens/ArrivalsScreen";
import { PlanScreen } from "./screens/PlanScreen";
import { MapScreen } from "./screens/MapScreen";
import { SettingsScreen } from "./screens/SettingsScreen";
import { NavigationScreen } from "./screens/NavigationScreen";
import type { TripResult } from "./api/types";

function Shell() {
  const { ready, error } = useAppData();
  const [tab, setTab] = useState<Tab>("arrivals");
  const [stationId, setStationId] = useState<string | null>(null);
  const [navTrip, setNavTrip] = useState<TripResult | null>(null);

  if (error) {
    return (
      <div className="app">
        <div className="center-msg">
          <p>Couldn't reach the backend API.</p>
          <p className="small">{error}</p>
          <p className="small faint">Is the server running? Try <code>npm run dev</code>.</p>
        </div>
      </div>
    );
  }
  if (!ready) {
    return (
      <div className="app">
        <div className="center-msg">
          <div className="spinner" style={{ margin: "0 auto 12px" }} />
          Loading the subway network…
        </div>
      </div>
    );
  }

  if (navTrip) return <NavigationScreen trip={navTrip} onExit={() => setNavTrip(null)} />;

  return (
    <div className="app">
      {tab === "arrivals" && <ArrivalsScreen stationId={stationId} onStationChange={setStationId} />}
      {tab === "plan" && <PlanScreen onStartNav={(t) => setNavTrip(t)} />}
      {tab === "map" && (
        <MapScreen
          onSelectStation={(id) => {
            setStationId(id);
            setTab("arrivals");
          }}
        />
      )}
      {tab === "settings" && <SettingsScreen />}
      <BottomNav tab={tab} onChange={setTab} />
    </div>
  );
}

export function App() {
  return (
    <GeolocationProvider>
      <AppDataProvider>
        <Shell />
      </AppDataProvider>
    </GeolocationProvider>
  );
}
