import { useEffect, useRef, useState } from "react";
import { useAppData } from "../data/AppData";
import type { Station } from "../api/types";
import { RouteBulletRow } from "./RouteBullet";

interface Props {
  placeholder?: string;
  value?: string; // display text of the current selection
  onSelectStation: (s: Station) => void;
  onUseLocation?: () => void;
  autoFocus?: boolean;
}

export function StationSearch({ placeholder, value, onSelectStation, onUseLocation, autoFocus }: Props) {
  const { searchStations } = useAppData();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const wrapRef = useRef<HTMLDivElement>(null);

  const results = open && query ? searchStations(query, 8) : [];
  const locationOption = !!onUseLocation;
  const optionCount = results.length + (locationOption ? 1 : 0);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const choose = (i: number) => {
    if (locationOption && i === 0) {
      onUseLocation?.();
      setOpen(false);
      setQuery("");
      return;
    }
    const s = results[i - (locationOption ? 1 : 0)];
    if (s) {
      onSelectStation(s);
      setQuery("");
      setOpen(false);
    }
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, optionCount - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(active);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

  return (
    <div className="search" ref={wrapRef}>
      <input
        value={open ? query : (query || value || "")}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onKeyDown={onKey}
        aria-label={placeholder}
      />
      {open && optionCount > 0 && (
        <div className="suggestions" role="listbox">
          {locationOption && (
            <button
              className={`suggestion ${active === 0 ? "active" : ""}`}
              onMouseEnter={() => setActive(0)}
              onClick={() => choose(0)}
            >
              <span className="ico" aria-hidden>📍</span>
              <span className="stack">
                <strong>Use current location</strong>
                <span className="tiny muted">Nearest station as origin</span>
              </span>
            </button>
          )}
          {results.map((s, i) => {
            const idx = i + (locationOption ? 1 : 0);
            return (
              <button
                key={s.id}
                className={`suggestion ${active === idx ? "active" : ""}`}
                onMouseEnter={() => setActive(idx)}
                onClick={() => choose(idx)}
              >
                <span className="stack" style={{ flex: 1 }}>
                  <span>{s.name}</span>
                </span>
                <RouteBulletRow routes={s.routes} />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
