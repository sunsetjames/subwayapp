import { describe, it, expect } from "vitest";
import { Raptor } from "./raptor.js";
import type { NetworkData, TimetableData } from "../static/types.js";

/**
 * Synthetic network:
 *   R1: A -> B -> C   (trains depart A at 60, 660, 1260; 120s between stops)
 *   R2: C -> D        (depart C at 360, 960, 1560)
 *   R3: E -> F        (depart E at 300, 900)
 *   footpath: B <-> E (100s walk)
 */
const mkTrip = (id: string, times: number[]) => ({ tripId: id, serviceId: "S", arr: times, dep: times });

const timetable: TimetableData = {
  patterns: [
    {
      id: 0, routeId: "R1", directionId: 0, headsign: "to C", stations: ["A", "B", "C"],
      trips: [mkTrip("t0", [60, 180, 300]), mkTrip("t1", [660, 780, 900]), mkTrip("t2", [1260, 1380, 1500])],
    },
    {
      id: 1, routeId: "R2", directionId: 0, headsign: "to D", stations: ["C", "D"],
      trips: [mkTrip("u0", [360, 480]), mkTrip("u1", [960, 1080]), mkTrip("u2", [1560, 1680])],
    },
    {
      id: 2, routeId: "R3", directionId: 0, headsign: "to F", stations: ["E", "F"],
      trips: [mkTrip("v0", [300, 420]), mkTrip("v1", [900, 1020])],
    },
  ],
  stopToPatterns: {
    A: [{ pattern: 0, index: 0 }],
    B: [{ pattern: 0, index: 1 }],
    C: [{ pattern: 0, index: 2 }, { pattern: 1, index: 0 }],
    D: [{ pattern: 1, index: 1 }],
    E: [{ pattern: 2, index: 0 }],
    F: [{ pattern: 2, index: 1 }],
  },
  calendar: [],
  calendarDates: [],
};

const network = {
  stations: {}, platforms: {}, routes: {},
  transfers: { B: [{ to: "E", walkSec: 100 }], E: [{ to: "B", walkSec: 100 }] },
} as unknown as NetworkData;

const allActive = () => 0;

describe("Raptor", () => {
  const raptor = new Raptor(timetable, network);

  it("plans a direct ride", () => {
    const j = raptor.plan("A", "C", 0, allActive);
    expect(j).not.toBeNull();
    expect(j!.arriveSec).toBe(300);
    expect(j!.transfers).toBe(0);
    expect(j!.legs).toHaveLength(1);
    expect(j!.legs[0]).toMatchObject({ type: "ride", routeId: "R1", boardStation: "A", alightStation: "C" });
  });

  it("plans a one-transfer journey across two lines", () => {
    const j = raptor.plan("A", "D", 0, allActive);
    expect(j!.arriveSec).toBe(480);
    expect(j!.transfers).toBe(1);
    expect(j!.legs.map((l) => (l as any).routeId)).toEqual(["R1", "R2"]);
  });

  it("waits for the next train when just missed", () => {
    const j = raptor.plan("A", "C", 65, allActive); // first A train left at 60
    expect(j!.legs[0]).toMatchObject({ boardTimeSec: 660, alightTimeSec: 900 });
  });

  it("uses a walking transfer (footpath) between complexes", () => {
    const j = raptor.plan("A", "F", 0, allActive);
    expect(j!.arriveSec).toBe(420);
    const kinds = j!.legs.map((l) => l.type);
    expect(kinds).toEqual(["ride", "walk", "ride"]);
    expect(j!.legs[1]).toMatchObject({ type: "walk", fromStation: "B", toStation: "E", walkSec: 100 });
  });

  it("returns null when origin equals destination", () => {
    expect(raptor.plan("A", "A", 0, allActive)).toBeNull();
  });

  it("respects service filtering (no trips running)", () => {
    const none = () => null;
    expect(raptor.plan("A", "C", 0, none)).toBeNull();
  });
});
