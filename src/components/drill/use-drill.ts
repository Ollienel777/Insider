"use client";

// The drill both the Drill screen and the printable plan show (SPEC §2 beat 7,
// issue #34): the floor from the Matterport adapter, loaded in the browser so
// it never leaves it (SPEC §4.5), then `runDrill` on it. Both pages call this
// one hook, so the plan on paper is the same report the screen played.
import { useEffect, useMemo, useState } from "react";
import { getMatterport } from "@/adapters/matterport";
import type { Building, FloorGraph } from "@/domain";
import { DRILL_FLOOR, simulateDrill, type DrillFloorChoice, type DrillReport } from "@/drill";

export type DrillLoad =
  | { status: "loading" }
  | { status: "ready"; floor: FloorGraph; live: boolean }
  | { status: "no-floor" }
  | { status: "error"; message: string };

export type Drill = { ok: true; report: DrillReport; baseline: DrillReport } | { ok: false; message: string };

/** The drill and its every-stair-open baseline, or why the inputs cannot describe one. */
export function runDrill(building: Building, floor: FloorGraph, choice: DrillFloorChoice = DRILL_FLOOR): Drill {
  try {
    return {
      ok: true,
      report: simulateDrill(building, floor, { floor: choice }),
      baseline: simulateDrill(building, floor, { floor: choice, blockedStair: null }),
    };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** Loads the building's floor and runs its drill; `retry` loads the floor again. */
export function useDrill(building: Building, heistMode?: string) {
  const [load, setLoad] = useState<DrillLoad>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    const matterport = getMatterport(heistMode);
    const fail = (error: unknown) => {
      if (live) setLoad({ status: "error", message: error instanceof Error ? error.message : String(error) });
    };
    matterport.adapter
      .loadFloor(building)
      .then((floor) => {
        if (!live) return;
        setLoad(floor ? { status: "ready", floor, live: floor.source === "matterport" } : { status: "no-floor" });
      }, fail)
      .catch(fail);
    return () => {
      live = false;
    };
  }, [building, heistMode, attempt]);

  const floor = load.status === "ready" ? load.floor : null;
  const drill = useMemo(() => (floor ? runDrill(building, floor) : null), [building, floor]);
  const retry = () => {
    setLoad({ status: "loading" });
    setAttempt((a) => a + 1);
  };
  return { load, drill, attempt, retry };
}
