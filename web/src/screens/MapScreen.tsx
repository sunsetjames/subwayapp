import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import { api } from "../api/client";
import { useAppData } from "../data/AppData";
import { useTheme } from "../theme/ThemeProvider";
import { useInterval } from "../hooks/useInterval";
import type { Vehicle } from "../api/types";

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function vehiclesToGeoJSON(vehicles: Vehicle[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: vehicles.map((v) => ({
      type: "Feature",
      properties: { color: v.routeColor, routeId: v.routeId },
      geometry: { type: "Point", coordinates: [v.lon, v.lat] },
    })),
  };
}

export function MapScreen({ onSelectStation }: { onSelectStation: (id: string) => void }) {
  const { stations } = useAppData();
  const { theme } = useTheme();
  const mapRef = useRef<maplibregl.Map | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const onSelectRef = useRef(onSelectStation);
  onSelectRef.current = onSelectStation;
  const [live, setLive] = useState<{ count: number; live: boolean } | null>(null);

  // init map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: {
        version: 8,
        sources: {},
        // No external tiles/glyphs -> no API key required; we draw GTFS geometry.
        layers: [{ id: "bg", type: "background", paint: { "background-color": cssVar("--map-bg") } }],
      },
      center: [-73.97, 40.74],
      zoom: 10.4,
      attributionControl: false,
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");
    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: "MTA GTFS · © OpenStreetMap",
      }),
    );

    map.on("load", async () => {
      // Subway lines from GTFS shapes.
      try {
        const shapes = await api.shapes();
        map.addSource("lines", { type: "geojson", data: shapes });
        map.addLayer({
          id: "lines",
          type: "line",
          source: "lines",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: {
            "line-color": ["concat", "#", ["get", "color"]] as unknown as string,
            "line-width": ["interpolate", ["linear"], ["zoom"], 9, 1.5, 13, 4] as unknown as number,
            "line-opacity": 0.85,
          },
        });
      } catch {
        /* lines are optional */
      }

      // Stations.
      const stationsFC: GeoJSON.FeatureCollection = {
        type: "FeatureCollection",
        features: stations.map((s) => ({
          type: "Feature",
          properties: { id: s.id, name: s.name },
          geometry: { type: "Point", coordinates: [s.lon, s.lat] },
        })),
      };
      map.addSource("stations", { type: "geojson", data: stationsFC });
      map.addLayer({
        id: "stations",
        type: "circle",
        source: "stations",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 2.2, 14, 5],
          "circle-color": cssVar("--surface"),
          "circle-stroke-color": cssVar("--text"),
          "circle-stroke-width": 1.4,
        },
      });

      // Live vehicles (derived positions).
      map.addSource("vehicles", { type: "geojson", data: vehiclesToGeoJSON([]) });
      map.addLayer({
        id: "vehicles",
        type: "circle",
        source: "vehicles",
        paint: {
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 3.5, 14, 7],
          "circle-color": ["concat", "#", ["get", "color"]] as unknown as string,
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 1.5,
        },
      });

      map.on("click", "stations", (e) => {
        const f = e.features?.[0];
        if (!f) return;
        const { id, name } = f.properties as { id: string; name: string };
        popupRef.current?.remove();
        const el = document.createElement("div");
        el.innerHTML = `<div style="font-weight:600;margin-bottom:6px">${name}</div>`;
        const btn = document.createElement("button");
        btn.textContent = "See arrivals →";
        btn.className = "btn btn-accent";
        btn.style.padding = "6px 10px";
        btn.onclick = () => {
          popupRef.current?.remove();
          onSelectRef.current(id);
        };
        el.appendChild(btn);
        popupRef.current = new maplibregl.Popup({ closeButton: true, offset: 8 })
          .setLngLat((f.geometry as GeoJSON.Point).coordinates as [number, number])
          .setDOMContent(el)
          .addTo(map);
      });
      map.on("mouseenter", "stations", () => (map.getCanvas().style.cursor = "pointer"));
      map.on("mouseleave", "stations", () => (map.getCanvas().style.cursor = ""));

      loadVehicles();
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-theme map paint when the theme changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    map.setPaintProperty("bg", "background-color", cssVar("--map-bg"));
    if (map.getLayer("stations")) {
      map.setPaintProperty("stations", "circle-color", cssVar("--surface"));
      map.setPaintProperty("stations", "circle-stroke-color", cssVar("--text"));
    }
  }, [theme]);

  const loadVehicles = () => {
    api
      .vehicles()
      .then((res) => {
        const src = mapRef.current?.getSource("vehicles") as maplibregl.GeoJSONSource | undefined;
        src?.setData(vehiclesToGeoJSON(res.vehicles));
        setLive({ count: res.vehicles.length, live: res.live });
      })
      .catch(() => setLive({ count: 0, live: false }));
  };
  useInterval(loadVehicles, 12000);

  return (
    <>
      <div className="map-wrap" ref={containerRef} />
      <div className="map-overlay">
        <span className="chip" style={{ background: "var(--surface)" }}>
          {live == null ? "Loading map…" : live.live ? `🟢 ${live.count} trains live` : "🔴 live positions unavailable"}
        </span>
      </div>
    </>
  );
}
