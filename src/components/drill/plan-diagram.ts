// The printed drill plan's floor diagram (issue #34): a top-down plan, as a
// fire safety plan is drawn, rather than the screen's isometric board. Every
// mark is placed from the report the Drill screen shows: the stairs and which
// one is blocked, the warden posts numbered as in the panel (W1, W2, ...), the
// routes people take and the bottleneck. Coordinates stay in floor units; the
// SVG's viewBox scales them to the sheet.
//
// Pure: no I/O, no clock.
import type { FloorGraph } from "@/domain";
import type { DrillReport } from "@/drill";

/** Floor units kept round the floor, so marks on its edge are not cut. */
const PAD = 1;
/** Room labels' font size, in floor units. */
export const PLAN_LABEL = 1.1;
/** The marks' own text (W1, BLOCKED, 6 IN): font size in floor units. */
export const MARK_FONT = 1;
/** A label's line height, in floor units. */
const LINE = 1.3;
/** Average advance of a sans character, as a share of its font size (Inter at 400). */
const CHAR = 0.56;
/** Advance of a mono character at `MARK_FONT`, with its letter spacing. */
const MONO = 0.66;
/** Space between a label and its room's edge, in floor units. */
const INSET = 0.7;
/** The clearance a stair landing's mark needs below its node, in floor units. */
const MARK = 1.2;

/** An axis-aligned box in floor units. */
export interface Box {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface PlanRoom {
  id: string;
  label: string;
  rect: { x: number; y: number; w: number; h: number };
  stair: boolean;
  blocked: boolean;
  /** The label set as lines that fit the room's width, and where the first baseline sits. */
  lines: string[];
  labelX: number;
  labelY: number;
  /** Which end of each line sits at `labelX`. */
  anchor: "start" | "end";
  /** The space the label takes. */
  box: Box;
  fontSize: number;
  lineHeight: number;
}

export interface PlanStair {
  nodeId: string;
  label: string;
  x: number;
  y: number;
  blocked: boolean;
  /** How many occupants the report sends down it. */
  people: number;
}

export interface PlanWarden {
  /** "W1", "W2", ... in the report's order, as the Drill panel and board number them. */
  id: string;
  roomId: string;
  label: string;
  doorId: string | null;
  x: number;
  y: number;
}

export interface PlanDiagram {
  viewBox: { x: number; y: number; w: number; h: number };
  rooms: PlanRoom[];
  /** Every leg someone walks, once, as floor coordinates. */
  routes: { x1: number; y1: number; x2: number; y2: number }[];
  stairs: PlanStair[];
  wardens: PlanWarden[];
  bottleneck: { x: number; y: number } | null;
  /** The space each stair, warden and queue mark takes, its text included. */
  marks: Box[];
}

/** Breaks `label` into lines of at most `width` floor units at `size`; a word longer than the width stands alone. */
export function wrapLabel(label: string, width: number, size: number): string[] {
  const fits = (s: string) => s.length * CHAR * size <= width;
  const lines: string[] = [];
  for (const word of label.split(/\s+/).filter(Boolean)) {
    const last = lines.at(-1);
    if (last !== undefined && fits(`${last} ${word}`)) lines[lines.length - 1] = `${last} ${word}`;
    else lines.push(word);
  }
  return lines;
}

/** True when two boxes share any area. */
export function overlaps(a: Box, b: Box): boolean {
  return a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
}

/**
 * The diagram of `report` on `floor`. A room's label sits in its top-left corner, as on a plan drawing,
 * unless a mark is there: then in the first of its other corners that is clear. A stair's label sits in its
 * bottom-left, below the landing where its mark is drawn. A label that does not fit its room at the normal
 * size is set smaller, down to two thirds of it.
 */
export function planDiagram(floor: FloorGraph, report: DrillReport): PlanDiagram {
  const nodes = new Map(floor.nodes.map((n) => [n.id, n]));
  const stairNodes = floor.nodes.filter((n) => n.tags.includes("stair"));
  const stairRooms = new Set(stairNodes.map((n) => n.roomId));
  const blockedNode = report.scenario.blockedStair?.nodeId ?? null;
  const blockedRoom = blockedNode ? nodes.get(blockedNode)?.roomId : undefined;

  const seen = new Map<string, { x1: number; y1: number; x2: number; y2: number }>();
  for (const o of report.occupants) {
    for (let i = 1; i < o.path.length; i++) {
      const [a, b] = [o.path[i - 1], o.path[i]].sort();
      const p = nodes.get(a)!;
      const q = nodes.get(b)!;
      seen.set(`${a}|${b}`, { x1: p.x, y1: p.y, x2: q.x, y2: q.y });
    }
  }

  const heading = new Map<string, number>();
  for (const o of report.occupants) if (o.stair) heading.set(o.stair, (heading.get(o.stair) ?? 0) + 1);
  const labelOf = new Map(floor.rooms.map((r) => [r.id, r.label]));
  const stairs: PlanStair[] = stairNodes.map((n) => ({
    nodeId: n.id,
    label: labelOf.get(n.roomId) ?? n.id,
    x: n.x,
    y: n.y,
    blocked: n.id === blockedNode,
    people: heading.get(n.id) ?? 0,
  }));

  const wardens: PlanWarden[] = report.wardenPosts.map((post, i) => {
    const n = nodes.get(post.nodeId)!;
    return { id: `W${i + 1}`, roomId: post.roomId, label: post.label, doorId: post.doorId, x: n.x, y: n.y };
  });

  const bottleneckNode = report.bottleneck ? nodes.get(report.bottleneck.nodeId) : undefined;
  const bottleneck = bottleneckNode ? { x: bottleneckNode.x, y: bottleneckNode.y } : null;

  // Where the marks are drawn, with their own text, so room labels keep clear of them.
  const stairText = (s: PlanStair) => (s.blocked ? "BLOCKED" : s.people > 0 ? `${s.people} IN` : "");
  const marks: Box[] = [
    ...stairs.map((s) => ({ x1: s.x - 1, y1: s.y - 1, x2: s.x + 1.5 + stairText(s).length * MONO, y2: s.y + 1 })),
    ...wardens.map((w) => ({ x1: w.x - 1, y1: w.y - 1.5, x2: w.x + 1.2 + w.id.length * MONO, y2: w.y + 1 })),
    ...(bottleneck ? [{ x1: bottleneck.x - 1.7, y1: bottleneck.y - 1.7, x2: bottleneck.x + 1.7, y2: bottleneck.y + 1.7 }] : []),
  ];

  const rooms: PlanRoom[] = floor.rooms.map((room) => {
    const width = room.rect.w - 2 * INSET;
    const stair = stairRooms.has(room.id);
    // A stair's label has the room below its lowest landing mark; any other room has all of its height.
    const landing = Math.max(...stairNodes.filter((n) => n.roomId === room.id).map((n) => n.y));
    const height = stair ? room.rect.y + room.rect.h - INSET - (landing + MARK) : room.rect.h - 2 * INSET;
    // The largest size, down to two thirds of the normal one, at which every line fits the width and the height.
    let fontSize = PLAN_LABEL;
    let lines = wrapLabel(room.label, width, fontSize);
    const fits = (size: number, set: string[]) =>
      set.every((l) => l.length * CHAR * size <= width) && size + (set.length - 1) * LINE * (size / PLAN_LABEL) <= height;
    for (let size = PLAN_LABEL; size >= (PLAN_LABEL * 2) / 3 - 1e-9; size -= 0.05) {
      fontSize = size;
      lines = wrapLabel(room.label, width, size);
      if (fits(size, lines)) break;
    }
    const lineHeight = LINE * (fontSize / PLAN_LABEL);
    const textW = Math.max(...lines.map((l) => l.length)) * CHAR * fontSize;
    const top = room.rect.y + INSET + fontSize;
    const bottom = room.rect.y + room.rect.h - INSET - (lines.length - 1) * lineHeight;
    const left = room.rect.x + INSET;
    const right = room.rect.x + room.rect.w - INSET;
    type Corner = { x: number; y: number; anchor: "start" | "end" };
    const corners: Corner[] = stair
      ? [{ x: left, y: bottom, anchor: "start" }]
      : [
          { x: left, y: top, anchor: "start" },
          { x: left, y: bottom, anchor: "start" },
          { x: right, y: top, anchor: "end" },
          { x: right, y: bottom, anchor: "end" },
        ];
    const boxOf = (c: Corner): Box => ({
      x1: c.anchor === "start" ? c.x : c.x - textW,
      y1: c.y - fontSize,
      x2: c.anchor === "start" ? c.x + textW : c.x,
      y2: c.y + (lines.length - 1) * lineHeight + 0.3,
    });
    const at = corners.find((c) => !marks.some((m) => overlaps(boxOf(c), m))) ?? corners[0];
    return {
      id: room.id,
      label: room.label,
      rect: room.rect,
      stair,
      blocked: room.id === blockedRoom,
      lines,
      labelX: at.x,
      labelY: at.y,
      anchor: at.anchor,
      box: boxOf(at),
      fontSize,
      lineHeight,
    };
  });

  // The frame holds every room, node and mark, the marks' text included.
  const xs = [
    ...floor.rooms.flatMap((r) => [r.rect.x, r.rect.x + r.rect.w]),
    ...floor.nodes.map((n) => n.x),
    ...marks.flatMap((m) => [m.x1, m.x2]),
  ];
  const ys = [
    ...floor.rooms.flatMap((r) => [r.rect.y, r.rect.y + r.rect.h]),
    ...floor.nodes.map((n) => n.y),
    ...marks.flatMap((m) => [m.y1, m.y2]),
  ];
  const minX = Math.min(...xs) - PAD;
  const minY = Math.min(...ys) - PAD;
  return {
    viewBox: { x: minX, y: minY, w: Math.max(...xs) + PAD - minX, h: Math.max(...ys) + PAD - minY },
    rooms,
    routes: [...seen.values()],
    stairs,
    wardens,
    bottleneck,
    marks,
  };
}

/** The plan's date as the drill record writes it: "November 13, 2026". */
export function planDate(date: Date): string {
  return date.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
}
