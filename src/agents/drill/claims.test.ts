// Every figure and claim in a recorded narrative, checked against the facts
// the simulation gives for its floor. A recording that matches its facts
// (narrator.test.ts) can still say something they do not support: that a room
// must be turned toward a stair it already uses, or that one node's queue is a
// whole room's. These tests read each sentence and fail on any number they
// cannot tie to a fact of what the sentence names, and on any claim the facts
// contradict.
import { describe, expect, it } from "vitest";
import { FIXTURE_BUILDINGS } from "@/adapters/costar/fake";
import { FIXTURE_FLOORS } from "@/adapters/matterport/fake";
import type { DrillReport as DrillNarrative } from "@/domain";
import { drillFacts, simulateDrill, type DrillFacts, type DrillFloorChoice } from "@/drill";
import { loadDrillRecording } from "./index";

const F1 = FIXTURE_BUILDINGS.find((b) => b.id === "F1")!;
const FLOOR = FIXTURE_FLOORS.F1;

function factsFor(floor: DrillFloorChoice): DrillFacts {
  const report = simulateDrill(F1, FLOOR, { floor });
  const baseline = simulateDrill(F1, FLOOR, { floor, blockedStair: null });
  return drillFacts(report, baseline, FLOOR);
}

/** Spelled-out amounts, which would slip past the number check. */
const NUMBER_WORDS =
  /\b(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|fifty|hundred|single|dozen|half|double|twice|both|nobody|no one|none)\b/i;
const QUEUE_WORDS = /\b(queue|queues|queued|queueing|wait|waits|waiting|choke|bottleneck|deep|crowd|crowds|crowded)\b/i;
const NUMBER = /\d{1,3}(?:,\d{3})+(?!\d)|\d+(?:\.\d+)?/g;
const num = (text: string) => Number(text.replace(/,/g, ""));
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** What in `narrative` the facts do not support; empty when every figure and claim holds. */
function unsupportedClaims(facts: DrillFacts, narrative: DrillNarrative): string[] {
  const problems: string[] = [];
  const sentences = [...narrative.scenario.split(/(?<=\.)\s+/), ...narrative.recommendations];
  const { zones, bottleneck, blockedStair, openStairs } = facts;
  const leaving = facts.headcount - facts.stranded;
  const floorWide = [facts.floor, facts.headcount, facts.timeToClearS, facts.baselineS, facts.timeToClearS - facts.baselineS];
  if (facts.stranded > 0) floorWide.push(facts.stranded, leaving);
  const labels = [...zones.map((z) => z.label), ...facts.wardenPosts.map((p) => p.label), ...openStairs];
  if (bottleneck) labels.push(bottleneck.label);
  if (blockedStair) labels.push(blockedStair);
  // Longest first, so "Suites 2202–2205" is masked whole before any shorter label inside it.
  labels.sort((a, b) => b.length - a.length);
  const last = Math.max(...zones.map((z) => z.clearedAtS ?? 0));

  for (const s of sentences) {
    const fail = (why: string) => problems.push(`${why}: "${s}"`);
    const named = zones.filter((z) => s.includes(z.label));
    const namesBottleneck = bottleneck !== null && s.includes(bottleneck.label);

    if (NUMBER_WORDS.test(s)) fail(`spells out an amount (${s.match(NUMBER_WORDS)![0]})`);
    if (!facts.allClear && /\bclears?\b/i.test(s)) fail("says the floor clears, but someone is cut off");

    // Every number must be a fact of the floor or of something the sentence names.
    const allowed = new Set(floorWide);
    for (const z of named) {
      allowed.add(z.occupants).add(z.rerouted);
      if (z.clearedAtS !== null) allowed.add(z.clearedAtS);
    }
    if (namesBottleneck) allowed.add(bottleneck.waitS).add(bottleneck.peakQueue).add(bottleneck.throughput);
    if (blockedStair && s.includes(blockedStair)) allowed.add(facts.wouldUse);
    let bare = s;
    for (const label of labels) bare = bare.split(label).join("#");
    bare = bare.replace(/\bd-[a-z0-9-]+/g, "#");
    for (const m of bare.matchAll(NUMBER)) {
      if (!allowed.has(num(m[0]))) fail(`states ${m[0]}, which is no fact of the floor or of what it names`);
    }

    // Door ids: each is the warden post of a room the sentence names.
    for (const door of s.match(/\bd-[a-z0-9-]+/g) ?? []) {
      const post = facts.wardenPosts.find((p) => p.doorId === door);
      if (!post) fail(`names ${door}, which is no warden post's door`);
      else if (!s.includes(post.label)) fail(`names ${door} without its room, ${post.label}`);
    }

    // Queues: only the bottleneck room queues, with the whole room's figures.
    if (QUEUE_WORDS.test(s)) {
      if (!bottleneck) fail("speaks of a queue, but nobody queued");
      else if (!namesBottleneck) fail(`speaks of a queue without naming the bottleneck, ${bottleneck.label}`);
      else {
        for (const m of s.matchAll(/up to (\d[\d,]*)/g)) {
          if (num(m[1]) !== bottleneck.peakQueue) fail(`says up to ${m[1]} queue, but the room's peak is ${bottleneck.peakQueue}`);
        }
        for (const m of s.matchAll(/(\d[\d,]*) s of waiting/g)) {
          if (num(m[1]) !== bottleneck.waitS) fail(`says ${m[1]} s of waiting, but the room's total is ${bottleneck.waitS}`);
        }
      }
    }
    for (const m of s.matchAll(/(all )?(\d[\d,]*) (?:of the \d+ )?(?:people )?pass(?:es)? through/g)) {
      if (!namesBottleneck) fail("says who passes through without naming the bottleneck");
      else if (num(m[2]) !== bottleneck.throughput) fail(`says ${m[2]} pass through, but ${bottleneck.throughput} do`);
      if (m[1] && num(m[2]) !== facts.headcount) fail(`says all ${m[2]}, but ${facts.headcount} are on the floor`);
    }

    // Turning: only a room whose people would have used the blocked stair, from it, toward an open one.
    if (/\bturns?\b/i.test(s) && !/no turning/i.test(s)) {
      if (named.length !== 1) fail("turns people without naming exactly one room");
      else {
        const z = named[0];
        if (z.rerouted === 0) fail(`turns ${z.label}, but none of its people would use ${blockedStair ?? "a blocked stair"}`);
        for (const m of s.matchAll(/its (\d[\d,]*) people/g)) {
          if (num(m[1]) !== z.rerouted) fail(`turns ${m[1]} of ${z.label}, but ${z.rerouted} would use the blocked stair`);
        }
      }
      const from = s.match(/from (.+?) to (.+?)(?=[:;,.]|$)/);
      if (!from) fail("turns people without saying from which stair to which");
      else {
        if (from[1] !== blockedStair) fail(`turns people from ${from[1]}, which is not the blocked stair`);
        if (!openStairs.includes(from[2])) fail(`turns people to ${from[2]}, which is not an open stair`);
      }
    }
    if (/no turning|already use/i.test(s)) {
      for (const z of named) if (z.rerouted > 0) fail(`says ${z.label} needs no turning, but ${z.rerouted} would use the blocked stair`);
    }

    // Per-room counts and times.
    for (const z of zones) {
      const label = escape(z.label);
      for (const m of s.matchAll(new RegExp(`(\\d[\\d,]*) in (?:the )?${label}`, "g"))) {
        if (num(m[1]) !== z.occupants) fail(`puts ${m[1]} in ${z.label}, but ${z.occupants} are there`);
      }
      for (const m of s.matchAll(new RegExp(`(?:the (\\d[\\d,]*)|all) from (?:the )?${label}`, "g"))) {
        const want = m[1] === undefined ? facts.wouldUse : num(m[1]);
        if (z.rerouted !== want) fail(`says ${m[0]} would use the blocked stair, but ${z.rerouted} of ${z.label} would`);
      }
    }
    if (/in a stair by (\d+) s/.test(s)) {
      const t = num(s.match(/in a stair by (\d+) s/)![1]);
      if (named.length !== 1 || named[0].clearedAtS !== t) fail(`says in a stair by ${t} s, which is no named room's time`);
    }
    if (/\blast into a stair\b/.test(s)) {
      if (named.length !== 1 || named[0].clearedAtS !== last) fail("names as last a room that is not the last out");
      const at = s.match(/at (\d+) s/);
      if (!at || num(at[1]) !== facts.timeToClearS) fail(`gives the last time as ${at?.[1]}, not ${facts.timeToClearS}`);
    }
    const inStair = s.match(/in a stair in (\d+) s, (\d+) s longer/);
    if (inStair && (num(inStair[1]) !== facts.timeToClearS || num(inStair[2]) !== facts.timeToClearS - facts.baselineS)) {
      fail("misstates the time to clear or its cost");
    }
    const wouldUse = s.match(/(\d+) of them would use/);
    if (wouldUse && (num(wouldUse[1]) !== facts.wouldUse || !blockedStair || !s.includes(blockedStair))) {
      fail(`says ${wouldUse[1]} would use the blocked stair, but ${facts.wouldUse} would`);
    }
    for (const m of s.matchAll(/all (\d[\d,]*) (?:people )?leave by (.+?)(?=[:;,.]|$)/g)) {
      if (num(m[1]) !== leaving) fail(`says all ${m[1]} leave, but ${leaving} can`);
      if (!openStairs.includes(m[2]) || openStairs.length !== 1) fail(`says all leave by ${m[2]}, which is not the one open stair`);
    }
    if (blockedStair && /\bblocks?\b/.test(s)) {
      const stair = s.match(/blocks (.+?)(?=[:;,.]|$)/)?.[1];
      if (stair !== undefined && stair !== blockedStair) fail(`says the drill blocks ${stair}, not ${blockedStair}`);
    }
  }

  // Every room that must be turned has a recommendation that turns it.
  for (const z of zones.filter((x) => x.rerouted > 0)) {
    if (!narrative.recommendations.some((r) => /\bturns?\b/i.test(r) && r.includes(z.label))) {
      problems.push(`no recommendation turns ${z.label}, whose ${z.rerouted} would use the blocked stair`);
    }
  }
  return problems;
}

describe("every figure and claim in the recorded narratives", () => {
  it("holds of the simulation's facts for its floor, on floor 22 and floor 21", async () => {
    const recording = (await loadDrillRecording("F1"))!;
    const byFloor = { 22: factsFor("staged"), 21: factsFor("busiest") } as Record<number, DrillFacts>;
    expect(recording.narratives.map((n) => n.facts.floor).sort()).toEqual([21, 22]);
    for (const { id, facts, narrative } of recording.narratives) {
      // The recording's own facts are the simulation's (narrator.test.ts), so check against the simulation's.
      expect(facts, id).toEqual(byFloor[facts.floor]);
      expect(unsupportedClaims(byFloor[facts.floor], narrative), id).toEqual([]);
    }
  });

  it("reports the whole bottleneck room's figures, not one node's", () => {
    // Floor 21's Main Corridor: every one of the 99 walks it, and its nodes together hold far more than any one does.
    const busiest = factsFor("busiest");
    expect(busiest.bottleneck).toEqual({ label: "Main Corridor", waitS: 2668, peakQueue: 53, throughput: 99 });
    // Floor 22's Dock Corridor: two of its nodes queue, one of them two deep.
    expect(factsFor("staged").bottleneck).toEqual({ label: "Dock Corridor", waitS: 8, peakQueue: 2, throughput: 6 });
  });

  it("tells which rooms would have used the blocked stair", () => {
    expect(factsFor("staged").zones.map((z) => [z.label, z.rerouted])).toEqual([
      ["Server Closet", 3],
      ["Records Room", 0],
    ]);
    expect(factsFor("busiest").zones.map((z) => [z.label, z.rerouted])).toEqual([
      ["Open Office 2210", 26],
      ["Suites 2202–2205", 0],
      ["Suites 2206–2209", 31],
    ]);
  });

  describe("fails a recording that drifts from the simulation", () => {
    const staged = factsFor("staged");
    const busiest = factsFor("busiest");
    const ok = (facts: DrillFacts) => {
      const n = { 22: "floor-22-staged", 21: "floor-21-busiest" }[facts.floor]!;
      return loadDrillRecording("F1").then((r) => r!.narratives.find((x) => x.id === n)!.narrative);
    };
    const withRec = (n: DrillNarrative, i: number, text: string): DrillNarrative => ({
      ...n,
      recommendations: n.recommendations.map((r, k) => (k === i ? text : r)),
    });

    it("turning a room that already uses the open stair (round 1's floor 22)", async () => {
      const n = withRec(
        await ok(staged),
        1,
        "Post a warden at the Records Room door (d-records-room) to turn its 3 people toward East Stair (Stair A) while West Stair (Stair B) is out.",
      );
      const problems = unsupportedClaims(staged, n);
      expect(problems.join("\n")).toMatch(/turns Records Room, but none of its people/);
    });

    it("leaving out a room that must be turned", async () => {
      const n = withRec(await ok(busiest), 1, "Post a warden at the Open Office 2210 door (d-2210-south) to keep its 26 people moving.");
      expect(unsupportedClaims(busiest, n).join("\n")).toMatch(/no recommendation turns Open Office 2210/);
    });

    it("one node's queue stated as the room's (round 1's figures)", async () => {
      const deep = { ...(await ok(staged)) };
      deep.scenario = deep.scenario.replace("up to 2 at once", "never more than one person deep");
      expect(unsupportedClaims(staged, deep).join("\n")).toMatch(/spells out an amount/);

      const twenty = withRec(await ok(busiest), 2, "Post a warden in the Main Corridor to keep its queue moving: up to 20 people wait in it at once.");
      expect(unsupportedClaims(busiest, twenty).join("\n")).toMatch(/up to 20 queue, but the room's peak is 53/);

      const waited = { ...(await ok(busiest)) };
      waited.scenario = waited.scenario.replace("2,668 s of waiting", "1,108 s of waiting");
      expect(unsupportedClaims(busiest, waited).join("\n")).toMatch(/1,108/);
    });

    it("a figure tied to the wrong room, a stray number, or a door from another room", async () => {
      const wrongCount = { ...(await ok(busiest)) };
      wrongCount.scenario = wrongCount.scenario.replace("42 in Suites 2202–2205", "41 in Suites 2202–2205");
      expect(unsupportedClaims(busiest, wrongCount).join("\n")).toMatch(/41/);

      const wrongDoor = withRec(await ok(staged), 1, "Post a warden at the Records Room door (d-server-closet) to keep its 3 people moving.");
      expect(unsupportedClaims(staged, wrongDoor).join("\n")).toMatch(/d-server-closet without its room/);

      const wrongTime = withRec(await ok(staged), 1, "Post a warden at the Records Room door (d-records-room): they are in a stair by 54 s.");
      expect(unsupportedClaims(staged, wrongTime).join("\n")).toMatch(/in a stair by 54 s/);
    });
  });
});
