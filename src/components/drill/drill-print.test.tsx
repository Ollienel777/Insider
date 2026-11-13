// The printed drill plan (issue #34) on F1 (Halvorsen Tower): the diagram's
// marks and the sheet's figures are the drill report's, on both floor
// choices, and the sheet carries the disclaimer, the method and the sign-off.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FIXTURE_BUILDINGS } from "@/adapters/costar/fake";
import { FIXTURE_FLOORS } from "@/adapters/matterport/fake";
import { simulateDrill, type DrillFloorChoice, type DrillReport } from "@/drill";
import { DrillPlanSheet, DrillPrintScreen, PLAN_DISCLAIMER, placementLine } from "./drill-print";
import { wardenCount } from "./drill-panel";
import { DRILL_DISCLAIMER } from "./drill-screen";
import { overlaps, planDate, planDiagram, wrapLabel } from "./plan-diagram";
import { seconds } from "./playback";
import { runDrill } from "./use-drill";

const F1 = FIXTURE_BUILDINGS.find((b) => b.id === "F1")!;
const FLOOR = FIXTURE_FLOORS.F1;
const drill = (floor: DrillFloorChoice) => {
  const run = runDrill(F1, FLOOR, floor);
  if (!run.ok) throw new Error(run.message);
  return run;
};
const staged = drill("staged");
const busiest = drill("busiest");
const DATE = new Date(2026, 10, 14, 9, 30);

const sheet = (run = staged) =>
  renderToStaticMarkup(
    <DrillPlanSheet building={F1} report={run.report} baseline={run.baseline} floor={FLOOR} liveScan={false} date={DATE} />,
  );
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
/** The text of every element carrying `testId`, in document order. */
const byTestId = (html: string, testId: string): string[] => {
  const out: string[] = [];
  const open = new RegExp(`<(\\w+)[^>]*data-testid="${testId}"[^>]*>`, "g");
  for (const m of html.matchAll(open)) {
    const tag = m[1];
    let depth = 1;
    let i = m.index! + m[0].length;
    const tags = new RegExp(`<(/?)${tag}\\b[^>]*>`, "g");
    tags.lastIndex = i;
    let t: RegExpExecArray | null;
    while ((t = tags.exec(html))) {
      depth += t[1] ? -1 : 1;
      if (depth === 0) {
        out.push(text(html.slice(i, t.index)).trim());
        break;
      }
    }
    i = tags.lastIndex;
  }
  return out;
};

describe("the plan diagram", () => {
  it("marks the report's stairs, blocked stair, warden posts, routes and queue, on either floor", () => {
    for (const { report } of [staged, busiest]) {
      const d = planDiagram(FLOOR, report);
      const stairs = FLOOR.nodes.filter((n) => n.tags.includes("stair")).map((n) => n.id);
      expect(d.stairs.map((s) => s.nodeId).sort()).toEqual([...stairs].sort());
      expect(d.stairs.filter((s) => s.blocked).map((s) => s.nodeId)).toEqual([report.scenario.blockedStair!.nodeId]);
      expect(d.stairs.filter((s) => !s.blocked).map((s) => s.nodeId).sort()).toEqual([...report.openStairs].sort());
      for (const s of d.stairs) {
        expect(s.people).toBe(report.occupants.filter((o) => o.stair === s.nodeId).length);
      }
      expect(d.wardens.map((w) => w.id)).toEqual(report.wardenPosts.map((_, i) => `W${i + 1}`));
      d.wardens.forEach((w, i) => {
        const node = FLOOR.nodes.find((n) => n.id === report.wardenPosts[i].nodeId)!;
        expect([w.x, w.y]).toEqual([node.x, node.y]);
      });
      const legs = new Set(report.occupants.flatMap((o) => o.path.slice(1).map((b, i) => [o.path[i], b].sort().join("|"))));
      expect(d.routes).toHaveLength(legs.size);
      if (report.bottleneck) {
        const node = FLOOR.nodes.find((n) => n.id === report.bottleneck!.nodeId)!;
        expect(d.bottleneck).toEqual({ x: node.x, y: node.y });
      } else expect(d.bottleneck).toBeNull();
    }
  });

  it("frames every room, and keeps each label inside its room and clear of every mark, on either floor", () => {
    for (const { report } of [staged, busiest]) {
      const d = planDiagram(FLOOR, report);
      for (const room of d.rooms) {
        expect(room.rect.x).toBeGreaterThanOrEqual(d.viewBox.x);
        expect(room.rect.x + room.rect.w).toBeLessThanOrEqual(d.viewBox.x + d.viewBox.w);
        expect(room.rect.y + room.rect.h).toBeLessThanOrEqual(d.viewBox.y + d.viewBox.h);
        expect(room.lines.join(" ")).toBe(room.label);
        expect(room.box.x1).toBeGreaterThanOrEqual(room.rect.x);
        expect(room.box.x2).toBeLessThanOrEqual(room.rect.x + room.rect.w);
        expect(room.box.y1).toBeGreaterThanOrEqual(room.rect.y);
        expect(room.box.y2).toBeLessThanOrEqual(room.rect.y + room.rect.h);
        for (const mark of d.marks) expect(overlaps(room.box, mark), `${room.label} under a mark`).toBe(false);
      }
      // Every mark, its text included, is inside the frame.
      for (const m of d.marks) {
        expect(m.x1).toBeGreaterThanOrEqual(d.viewBox.x);
        expect(m.x2).toBeLessThanOrEqual(d.viewBox.x + d.viewBox.w);
        expect(m.y1).toBeGreaterThanOrEqual(d.viewBox.y);
        expect(m.y2).toBeLessThanOrEqual(d.viewBox.y + d.viewBox.h);
      }
    }
    const d = planDiagram(FLOOR, staged.report);
    // A stair's label sits low in its room, clear of the landing's mark.
    const west = d.rooms.find((r) => r.id === "west-stair")!;
    const landing = FLOOR.nodes.find((n) => n.id === "ws-landing")!;
    expect(west.labelY - west.fontSize).toBeGreaterThan(landing.y + 1);
  });

  it("wraps a label by words to fit a width", () => {
    expect(wrapLabel("West Stair (Stair B)", 5.6, 1.1)).toEqual(["West", "Stair", "(Stair B)"]);
    expect(wrapLabel("West Stair (Stair B)", 5.6, 0.9)).toEqual(["West Stair", "(Stair B)"]);
    expect(wrapLabel("Suites 2202–2205", 20, 1.1)).toEqual(["Suites 2202–2205"]);
    expect(wrapLabel("Server Closet", 4.6, 1.1)).toEqual(["Server", "Closet"]);
  });

  it("dates the plan as the record writes it", () => {
    expect(planDate(DATE)).toBe("November 14, 2026");
  });
});

describe("the printed sheet", () => {
  it("prints the report's time to clear, headcount and per-zone figures, on either floor", () => {
    for (const run of [staged, busiest]) {
      const { report, baseline } = run;
      const html = sheet(run);
      expect(byTestId(html, "plan-time")).toEqual([seconds(report.timeToClearS)]);
      expect(byTestId(html, "plan-baseline")[0]).toContain(seconds(baseline.timeToClearS));
      expect(byTestId(html, "plan-headcount")).toEqual([`${report.headcount.count} occupants`]);
      expect(byTestId(html, "plan-floor")).toEqual([`Floor ${report.headcount.floor}`]);
      expect(byTestId(html, "plan-zone-row")).toEqual(
        report.zones.map((z) => `${z.label} ${z.occupants} ${z.clearedAtS === null ? "cut off" : seconds(z.clearedAtS)}`),
      );
      expect(byTestId(html, "plan-warden-row")).toEqual(
        report.wardenPosts.map((p, i) => `W${i + 1} ${p.label} · ${p.doorId ? `door ${p.doorId}` : "at its way out"} ${wardenCount(p)}`),
      );
      expect(byTestId(html, "plan-blocked")).toEqual([`${report.scenario.blockedStair!.label} blocked`]);
      expect(byTestId(html, "plan-scenario-rule")).toEqual([`${report.scenario.rule}.`]);
      expect(byTestId(html, "plan-headcount-rule")[0]).toContain(`${report.headcount.rule}.`);
    }
    // The two floors differ, so a figure fixed in the sheet would be wrong on one of them.
    expect(staged.report.headcount.count).not.toBe(busiest.report.headcount.count);
  });

  it("names the building and the date, and carries the disclaimer, the method and the sign-off", () => {
    const html = sheet();
    expect(byTestId(html, "plan-building")).toEqual(["Halvorsen Tower"]);
    expect(byTestId(html, "plan-date")).toEqual(["November 14, 2026"]);
    expect(byTestId(html, "plan-disclaimer")).toEqual([PLAN_DISCLAIMER.replace(/'/g, "'")]);
    expect(PLAN_DISCLAIMER.startsWith(DRILL_DISCLAIMER)).toBe(true);
    expect(PLAN_DISCLAIMER).toContain("not a certified evacuation plan");
    expect(byTestId(html, "plan-headcount-rule")[0]).toContain(placementLine(staged.report.placement));
    expect(byTestId(html, "plan-headcount-rule")[0]).toContain("1.2 m/s");
    const signoff = byTestId(html, "plan-signoff")[0];
    for (const field of ["Drill date", "Floor clear at", "Headcount at assembly", "Fire safety director", "Signature"]) {
      expect(signoff).toContain(field);
    }
  });

  it("says the floor is not clear, and never prints a time to clear, when anyone is cut off", () => {
    // Block both stairs' way down by blocking one and cutting the other's room off the board.
    const lone = { ...FLOOR, edges: FLOOR.edges.filter((e) => e.a !== "es-landing" && e.b !== "es-landing") };
    const report: DrillReport = simulateDrill(F1, lone, { blockedStair: "ws-landing" });
    const baseline = simulateDrill(F1, lone, { blockedStair: null });
    expect(report.allClear).toBe(false);
    const html = renderToStaticMarkup(
      <DrillPlanSheet building={F1} report={report} baseline={baseline} floor={lone} liveScan={false} date={DATE} />,
    );
    expect(byTestId(html, "plan-time")).toEqual([`${report.stranded.length} cut off`]);
    expect(text(html)).toContain("Floor not clear");
    expect(text(html)).not.toContain("Time to clear");
    expect(byTestId(html, "plan-stranded").length).toBe(1);
  });

  it("first paints a skeleton sheet, with its print button disabled until the drill has run", () => {
    const html = renderToStaticMarkup(<DrillPrintScreen building={F1} heistMode="fake" />);
    expect(html).toContain('data-testid="plan-skeleton"');
    expect(html).toMatch(/<button[^>]*data-testid="plan-print"[^>]*disabled=""|<button[^>]*disabled=""[^>]*data-testid="plan-print"/);
    expect(html).toContain('href="/b/F1/drill"');
  });
});
