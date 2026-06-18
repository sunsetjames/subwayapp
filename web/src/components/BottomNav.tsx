export type Tab = "arrivals" | "plan" | "map" | "settings";

const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "arrivals", label: "Arrivals", icon: "🕒" },
  { id: "plan", label: "Plan", icon: "🧭" },
  { id: "map", label: "Map", icon: "🗺️" },
  { id: "settings", label: "Settings", icon: "⚙️" },
];

export function BottomNav({ tab, onChange }: { tab: Tab; onChange: (t: Tab) => void }) {
  return (
    <nav className="bottom-nav" aria-label="Primary">
      {TABS.map((t) => (
        <button
          key={t.id}
          className={`nav-item ${tab === t.id ? "active" : ""}`}
          aria-current={tab === t.id}
          onClick={() => onChange(t.id)}
        >
          <span className="ico" aria-hidden>
            {t.icon}
          </span>
          {t.label}
        </button>
      ))}
    </nav>
  );
}
