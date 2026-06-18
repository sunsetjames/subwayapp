/**
 * RAPTOR (Round-bAsed Public Transit Optimized Router) — a transit-aware
 * earliest-arrival planner over the static timetable. Each round adds one more
 * train, so transfers fall out naturally and wait-for-next-train time is modeled
 * exactly (not approximated by distance). Footpaths model walking transfers
 * between station complexes.
 *
 * Output times are "seconds after the query day's midnight" (can exceed 86400).
 * Realtime adjustment + epoch/walking enrichment happens in journey.ts so this
 * stays a clean, testable schedule planner.
 */
import type { NetworkData, Pattern, TimetableData } from "../static/types.js";

const MAX_ROUNDS = 6; // up to 5 transfers — ample for the NYC system

export interface RideLeg {
  type: "ride";
  routeId: string;
  headsign: string;
  boardStation: string;
  alightStation: string;
  boardTimeSec: number;
  alightTimeSec: number;
  tripId: string;
  /** intermediate station ids between board and alight (exclusive). */
  intermediate: string[];
}

export interface WalkLeg {
  type: "walk";
  fromStation: string;
  toStation: string;
  walkSec: number;
}

export type Leg = RideLeg | WalkLeg;

export interface Journey {
  legs: Leg[];
  departSec: number;
  arriveSec: number;
  transfers: number;
}

interface RideLabel {
  kind: "ride";
  pattern: number;
  tripId: string;
  boardStation: string;
  boardIdx: number;
  boardTimeSec: number;
  alightStation: string;
  alightIdx: number;
  alightTimeSec: number;
}
interface WalkLabel {
  kind: "walk";
  from: string;
  walkSec: number;
}
type Label = RideLabel | WalkLabel;

const INF = Number.POSITIVE_INFINITY;

export class Raptor {
  private patterns: Pattern[];
  private stopToPatterns: TimetableData["stopToPatterns"];
  private transfers: NetworkData["transfers"];

  constructor(timetable: TimetableData, network: NetworkData) {
    this.patterns = timetable.patterns;
    this.stopToPatterns = timetable.stopToPatterns;
    this.transfers = network.transfers;
  }

  /**
   * Plan source -> target departing at departSec (seconds after query-day midnight).
   * `shiftOf(trip)` classifies a trip for the service day: 0 = runs today as-is,
   * -86400 = an after-midnight trip carried over from yesterday, null = not running.
   */
  plan(
    source: string,
    target: string,
    departSec: number,
    shiftOf: (serviceId: string, firstDep: number) => number | null,
  ): Journey | null {
    if (source === target) return null;

    const tau: Map<string, number>[] = Array.from({ length: MAX_ROUNDS + 1 }, () => new Map());
    const labels: Map<string, Label>[] = Array.from({ length: MAX_ROUNDS + 1 }, () => new Map());
    const best = new Map<string, number>(); // earliest arrival across rounds (for pruning)

    const setTau = (k: number, stop: string, t: number, label: Label) => {
      tau[k]!.set(stop, t);
      labels[k]!.set(stop, label);
      best.set(stop, Math.min(best.get(stop) ?? INF, t));
    };

    tau[0]!.set(source, departSec);
    best.set(source, departSec);
    let marked = new Set<string>([source]);

    // Initial footpaths from source so round 1 can board at walk-adjacent stations.
    for (const tr of this.transfers[source] ?? []) {
      const t = departSec + tr.walkSec;
      tau[0]!.set(tr.to, t);
      labels[0]!.set(tr.to, { kind: "walk", from: source, walkSec: tr.walkSec });
      best.set(tr.to, t);
      marked.add(tr.to);
    }

    for (let k = 1; k <= MAX_ROUNDS; k++) {
      // 1. collect patterns reachable from marked stops, at their earliest stop index.
      const queue = new Map<number, number>();
      for (const stop of marked) {
        for (const sp of this.stopToPatterns[stop] ?? []) {
          const cur = queue.get(sp.pattern);
          if (cur === undefined || sp.index < cur) queue.set(sp.pattern, sp.index);
        }
      }
      marked = new Set();

      // 2. scan patterns.
      for (const [patternId, startIdx] of queue) {
        const pattern = this.patterns[patternId]!;
        let trip: { tripId: string; arr: number[]; dep: number[]; shift: number } | null = null;
        let boardStation = "";
        let boardIdx = -1;
        let boardTime = 0;

        for (let i = startIdx; i < pattern.stations.length; i++) {
          const stop = pattern.stations[i]!;

          // alight: if currently on a trip, try to improve arrival at this stop.
          if (trip) {
            const arrT = trip.arr[i]! + trip.shift;
            const bound = Math.min(best.get(stop) ?? INF, best.get(target) ?? INF);
            if (arrT < bound) {
              setTau(k, stop, arrT, {
                kind: "ride",
                pattern: patternId,
                tripId: trip.tripId,
                boardStation,
                boardIdx,
                boardTimeSec: boardTime,
                alightStation: stop,
                alightIdx: i,
                alightTimeSec: arrT,
              });
              marked.add(stop);
            }
          }

          // board/hop: can we catch an (earlier) trip here using last round's arrival?
          const prev = tau[k - 1]!.get(stop);
          if (prev !== undefined && (!trip || prev <= trip.dep[i]! + trip.shift)) {
            const et = this.earliestTrip(pattern, i, prev, shiftOf);
            if (et && (!trip || et.dep[i]! + et.shift < trip.dep[i]! + trip.shift)) {
              trip = et;
              boardStation = stop;
              boardIdx = i;
              boardTime = et.dep[i]! + et.shift;
            }
          }
        }
      }

      // 3. footpaths from stops improved this round.
      for (const stop of [...marked]) {
        const base = tau[k]!.get(stop);
        if (base === undefined) continue;
        for (const tr of this.transfers[stop] ?? []) {
          const t = base + tr.walkSec;
          if (t < (best.get(tr.to) ?? INF)) {
            setTau(k, tr.to, t, { kind: "walk", from: stop, walkSec: tr.walkSec });
            marked.add(tr.to);
          }
        }
      }

      if (marked.size === 0) break;
    }

    return this.reconstruct(source, target, departSec, tau, labels);
  }

  /** First runnable trip on `pattern` whose departure at stop `idx` is >= `after`. */
  private earliestTrip(
    pattern: Pattern,
    idx: number,
    after: number,
    shiftOf: (serviceId: string, firstDep: number) => number | null,
  ) {
    let bestTrip: { tripId: string; arr: number[]; dep: number[]; shift: number } | null = null;
    let bestDep = INF;
    for (const t of pattern.trips) {
      const shift = shiftOf(t.serviceId, t.dep[0]!);
      if (shift === null) continue;
      const dep = t.dep[idx]! + shift;
      if (dep >= after && dep < bestDep) {
        bestDep = dep;
        bestTrip = { tripId: t.tripId, arr: t.arr, dep: t.dep, shift };
      }
    }
    return bestTrip;
  }

  private reconstruct(
    source: string,
    target: string,
    departSec: number,
    tau: Map<string, number>[],
    labels: Map<string, Label>[],
  ): Journey | null {
    // Best round that reached the target.
    let bestK = -1;
    let bestArr = INF;
    for (let k = 1; k <= MAX_ROUNDS; k++) {
      const a = tau[k]!.get(target);
      if (a !== undefined && a < bestArr) {
        bestArr = a;
        bestK = k;
      }
    }
    if (bestK < 0) return null;

    const legs: Leg[] = [];
    let stop = target;
    let k = bestK;
    let guard = 0;
    while (stop !== source && guard++ < 64) {
      const label = labels[k]!.get(stop);
      if (!label) break;
      if (label.kind === "walk") {
        legs.push({ type: "walk", fromStation: label.from, toStation: stop, walkSec: label.walkSec });
        stop = label.from; // same round (footpath applied after the trip that reached `from`)
      } else {
        const pattern = this.patterns[label.pattern]!;
        legs.push({
          type: "ride",
          routeId: pattern.routeId,
          headsign: pattern.headsign,
          boardStation: label.boardStation,
          alightStation: label.alightStation,
          boardTimeSec: label.boardTimeSec,
          alightTimeSec: label.alightTimeSec,
          tripId: label.tripId,
          intermediate: pattern.stations.slice(label.boardIdx + 1, label.alightIdx),
        });
        stop = label.boardStation;
        k -= 1; // boarding used the previous round's arrival at boardStation
      }
    }
    legs.reverse();
    if (legs.length === 0) return null;

    const transfers = legs.filter((l) => l.type === "ride").length - 1;
    return { legs, departSec, arriveSec: bestArr, transfers: Math.max(0, transfers) };
  }
}
