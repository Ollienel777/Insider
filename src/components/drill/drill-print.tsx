"use client";

import Link from "next/link";
import { ArrowLeft, Printer } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { Building, FloorGraph } from "@/domain";
import { NODE_CAPACITY, TICK_S, WALK_SPEED_M_S, type DrillReport } from "@/drill";
import { cityName } from "@/lib/cities";
import { bottleneckLine, strandedLines, wardenCount } from "./drill-panel";
import { DRILL_DISCLAIMER } from "./drill-screen";
import { planDate, planDiagram, type PlanDiagram } from "./plan-diagram";
import { planNumberedAs, seconds } from "./playback";
import { useDrill } from "./use-drill";

/**
 * What the plan adds to the screen's disclaimer: on paper, filed as a drill record, it must not pass for the
 * building's approved plan.
 */
export const PLAN_DISCLAIMER = `${DRILL_DISCLAIMER} It is not a certified evacuation plan: the building's approved fire safety plan and the fire department's instructions come first.`;

/**
 * The printable drill plan (issue #34, SPEC §2 beat 7): what the fire safety director files after the drill.
 * It runs the drill with the same hook, on the same floor, as the Drill screen (`useDrill`), and every figure
 * on the sheet is read from that report, so the paper and the screen cannot disagree.
 */
export function DrillPrintScreen({ building, heistMode }: { building: Building; heistMode?: string }) {
  const { load, drill, retry } = useDrill(building, heistMode);
  const [today] = useState(() => new Date());
  const ready = load.status === "ready" && drill?.ok ? { floor: load.floor, live: load.live, ...drill } : null;
  const drillHref = `/b/${encodeURIComponent(building.id)}/drill`;

  let body: ReactNode;
  if (ready) {
    body = (
      <DrillPlanSheet
        building={building}
        report={ready.report}
        baseline={ready.baseline}
        floor={ready.floor}
        liveScan={ready.live}
        date={today}
      />
    );
  } else if (load.status === "no-floor") {
    body = (
      <SheetMessage
        testId="plan-empty"
        title="This building has no floor plan to print yet."
        body="Only Halvorsen Tower has a floor plan so far. Pick it on the map to run and print its drill."
        action={
          <Link href="/" className={buttonVariants({ variant: "secondary" })}>
            Back to the map
          </Link>
        }
      />
    );
  } else if (load.status === "error" || (drill && !drill.ok)) {
    body = (
      <SheetMessage
        testId="plan-error"
        title="The drill plan couldn't be set up."
        body={load.status === "error" ? load.message : drill && !drill.ok ? drill.message : ""}
        action={<Button onClick={retry}>Retry</Button>}
      />
    );
  } else {
    body = <SheetSkeleton />;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col print:block">
      <div className="flex h-14 shrink-0 items-center gap-3 border-b border-border bg-surface-1 px-4 md:px-6 print:hidden">
        <Link href={drillHref} className={buttonVariants({ variant: "ghost" })}>
          <ArrowLeft aria-hidden />
          Back to the drill
        </Link>
        <span aria-hidden className="h-4 w-px bg-border max-md:hidden" />
        <h1 className="truncate text-sm text-text-1 max-md:hidden">Drill plan · one US Letter page</h1>
        <Button
          variant="primary"
          className="ml-auto"
          data-testid="plan-print"
          disabled={!ready}
          onClick={() => window.print()}
        >
          <Printer aria-hidden />
          Print
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto bg-surface-0 px-4 py-6 md:px-6 print:block print:overflow-visible print:p-0">
        {body}
      </div>
    </div>
  );
}

/** The sheet itself: one US Letter page, ink on paper. */
export function DrillPlanSheet({
  building,
  report,
  baseline,
  floor,
  liveScan,
  date,
}: {
  building: Building;
  report: DrillReport;
  /** The same drill with every stair open. */
  baseline: DrillReport;
  floor: FloorGraph;
  liveScan: boolean;
  date: Date;
}) {
  const diagram = useMemo(() => planDiagram(floor, report), [floor, report]);
  const blocked = report.scenario.blockedStair;
  const count = report.headcount.count;
  const occupants = `${count.toLocaleString("en-US")} ${count === 1 ? "occupant" : "occupants"}`;
  const moving = report.occupants.filter((o) => o.clearedAtS !== null).length;
  const numberedAs = planNumberedAs(
    floor.rooms.map((r) => r.label),
    report.headcount.floor,
  );

  return (
    <article
      data-testid="drill-plan"
      aria-label={`Evacuation drill plan, ${building.name}, floor ${report.headcount.floor}`}
      className="print-sheet @container mx-auto flex flex-col gap-3 rounded-sm shadow-e-2 print:rounded-none"
    >
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 border-b border-ink-1 pb-2">
        <div className="flex min-w-0 flex-col">
          <p className="label-caps text-ink-3">Evacuation drill plan and record</p>
          <h2 data-testid="plan-building" className="text-xl font-semibold text-ink-1">
            {building.name}
          </h2>
          <p className="text-sm text-ink-2">
            {building.neighbourhood}, {cityName(building.city)} · {building.stories} stories ·{" "}
            <span data-testid="plan-floor">Floor {report.headcount.floor}</span>
          </p>
        </div>
        <dl className="flex shrink-0 flex-col items-end gap-1 text-right">
          <dt className="label-caps text-ink-3">Prepared</dt>
          <dd data-testid="plan-date" className="font-mono text-sm text-ink-1">
            {planDate(date)}
          </dd>
        </dl>
      </header>

      <section aria-labelledby="plan-scenario-label" className="grid grid-cols-1 gap-x-4 gap-y-1 @min-[560px]:grid-cols-[96px_minmax(0,1fr)]">
        <h3 id="plan-scenario-label" className="label-caps text-ink-3">
          Scenario
        </h3>
        <div className="flex flex-col gap-1">
          {blocked ? (
            <p data-testid="plan-blocked" className="border-l-2 border-danger pl-2 text-sm font-medium text-ink-1">
              {blocked.label} blocked
            </p>
          ) : null}
          <p data-testid="plan-scenario-rule" className="text-xs text-ink-2">
            {report.scenario.rule}.
          </p>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 @min-[560px]:grid-cols-[minmax(0,1fr)_272px]">
        <div className="min-w-0">
          <PlanSvg diagram={diagram} label={diagramLabel(report)} />
        </div>

        <div className="flex flex-col gap-3">
          <section aria-labelledby="plan-clear-label" className="flex flex-col gap-1">
            <h3 id="plan-clear-label" className="label-caps text-ink-3">
              {report.allClear ? "Time to clear" : "Floor not clear"}
            </h3>
            {report.allClear ? (
              <p data-testid="plan-time" className="text-2xl font-semibold tabular-nums text-ink-1">
                {seconds(report.timeToClearS)}
              </p>
            ) : (
              <p data-testid="plan-time" className="text-2xl font-semibold tabular-nums text-ink-1">
                {report.stranded.length} cut off
              </p>
            )}
            <p data-testid="plan-baseline" className="text-xs text-ink-2">
              {!report.allClear
                ? moving > 0
                  ? `The other ${moving} are in a stair by ${seconds(report.timeToClearS)}.`
                  : "Nobody can reach an open stair."
                : blocked
                  ? `With ${blocked.label} blocked. ${seconds(baseline.timeToClearS)} with every stair open.`
                  : "Every stair open."}
            </p>
          </section>

          <section aria-labelledby="plan-headcount-label" className="flex flex-col gap-1">
            <h3 id="plan-headcount-label" className="label-caps text-ink-3">
              Headcount
            </h3>
            <p className="flex items-baseline gap-2">
              <span data-testid="plan-headcount" className="text-lg font-semibold tabular-nums text-ink-1">
                {occupants}
              </span>
              <span className="text-xs text-ink-2">estimated</span>
            </p>
          </section>

          <section aria-labelledby="plan-bottleneck-label" className="flex flex-col gap-1">
            <h3 id="plan-bottleneck-label" className="label-caps text-ink-3">
              Bottleneck
            </h3>
            {report.bottleneck ? (
              <>
                <p data-testid="plan-bottleneck" className="text-sm font-medium text-ink-1">
                  {report.bottleneck.label}
                </p>
                <p className="text-xs text-ink-2">{bottleneckLine(report.bottleneck, count)}</p>
              </>
            ) : (
              <p data-testid="plan-bottleneck" className="text-xs text-ink-2">
                Nobody queued: every door and landing took people as fast as they arrived.
              </p>
            )}
          </section>

          <ul aria-label="Key to the plan" className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-ink-2">
            <LegendItem swatch={<circle cx="6" cy="6" r="4" style={{ fill: "var(--ink-1)" }} />}>Open stair</LegendItem>
            <LegendItem
              swatch={
                <g style={{ stroke: "var(--danger)" }} strokeWidth="1.6" strokeLinecap="round">
                  <line x1="2.5" y1="2.5" x2="9.5" y2="9.5" />
                  <line x1="2.5" y1="9.5" x2="9.5" y2="2.5" />
                </g>
              }
            >
              Blocked stair
            </LegendItem>
            <LegendItem
              swatch={<path d="M 6 1.5 L 10.5 6 L 6 10.5 L 1.5 6 Z" style={{ fill: "var(--paper)", stroke: "var(--ink-1)" }} strokeWidth="1.2" />}
            >
              Warden post
            </LegendItem>
            <LegendItem swatch={<line x1="1" y1="6" x2="11" y2="6" style={{ stroke: "var(--ink-2)" }} strokeWidth="1.6" />}>
              Route to a stair
            </LegendItem>
            {diagram.bottleneck ? (
              <LegendItem
                swatch={<circle cx="6" cy="6" r="4.5" fill="none" style={{ stroke: "var(--ink-1)" }} strokeWidth="1" strokeDasharray="2 1.5" />}
              >
                Queue
              </LegendItem>
            ) : null}
          </ul>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 @min-[560px]:grid-cols-[2fr_3fr]">
        <section aria-labelledby="plan-zones-label" className="flex flex-col gap-1">
          <h3 id="plan-zones-label" className="label-caps text-ink-3">
            Clear time by zone
          </h3>
          <table data-testid="plan-zones" className="w-full text-xs">
            <thead>
              <tr className="border-b border-ink-3 text-left">
                <PlanTh>Zone</PlanTh>
                <PlanTh right>People</PlanTh>
                <PlanTh right>Clear at</PlanTh>
              </tr>
            </thead>
            <tbody>
              {report.zones.map((zone) => (
                <tr key={zone.roomId} data-testid="plan-zone-row" className="border-b border-rule last:border-b-0">
                  <td className="py-1 text-ink-1">{zone.label}</td>
                  <td className="py-1 text-right font-mono text-ink-1">{zone.occupants}</td>
                  <td className="py-1 text-right font-mono text-ink-1">
                    {zone.clearedAtS === null ? "cut off" : seconds(zone.clearedAtS)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section aria-labelledby="plan-wardens-label" className="flex flex-col gap-1">
          <h3 id="plan-wardens-label" className="label-caps text-ink-3">
            Warden posts
          </h3>
          {report.wardenPosts.length > 0 ? (
            <table data-testid="plan-wardens" className="w-full text-xs">
              <thead>
                <tr className="border-b border-ink-3 text-left">
                  <PlanTh>Post</PlanTh>
                  <PlanTh>Zone and door</PlanTh>
                  <PlanTh right>Sees out</PlanTh>
                </tr>
              </thead>
              <tbody>
                {report.wardenPosts.map((post, i) => (
                  <tr key={`${post.roomId}>${post.nodeId}`} data-testid="plan-warden-row" className="border-b border-rule last:border-b-0">
                    <td className="w-12 py-1 font-mono text-ink-1">W{i + 1}</td>
                    <td className="py-1 text-ink-1">
                      {post.label}
                      <span className="font-mono text-ink-2"> · {post.doorId ? `door ${post.doorId}` : "at its way out"}</span>
                    </td>
                    <td className="py-1 pl-2 text-right font-mono whitespace-nowrap text-ink-1">{wardenCount(post)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-xs text-ink-2">No zone has a way out to post a warden at.</p>
          )}
        </section>
      </div>

      {report.stranded.length > 0 ? (
        <section aria-labelledby="plan-stranded-label" className="flex flex-col gap-1">
          <h3 id="plan-stranded-label" className="label-caps text-ink-1">
            Cannot reach a stair
          </h3>
          <ul data-testid="plan-stranded" className="text-xs text-ink-1">
            {strandedLines(report).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="plan-method-label" className="flex flex-col gap-1">
        <h3 id="plan-method-label" className="label-caps text-ink-3">
          Headcount method
        </h3>
        <p data-testid="plan-headcount-rule" className="text-xs text-ink-2">
          {report.headcount.rule}. {placementLine(report.placement)} Each walks to
          the nearest open stair at {WALK_SPEED_M_S} m/s, and a door or landing lets {NODE_CAPACITY}{" "}
          {NODE_CAPACITY === 1 ? "person" : "people"} through every {TICK_S === 1 ? "second" : `${TICK_S} seconds`}, so a
          shared one queues. Floor plan {liveScan ? "from the building's Matterport scan" : "from the fixture floor"}
          {numberedAs !== null ? `; the typical floor plan, so its suites carry floor ${numberedAs}'s numbers` : ""}.
        </p>
      </section>

      <section aria-labelledby="plan-signoff-label" data-testid="plan-signoff" className="flex flex-col gap-1 border-t border-ink-1 pt-2">
        <h3 id="plan-signoff-label" className="label-caps text-ink-3">
          Drill record
        </h3>
        <div className="grid grid-cols-2 gap-x-5 gap-y-2 @min-[560px]:grid-cols-4">
          <Field label="Drill date" />
          <Field label="Alarm sounded at" />
          <Field label="Floor clear at" />
          <Field label="Headcount at assembly" />
          <Field label="Stairs used" />
          <Field label="Wardens present" />
          <Field label="Fire safety director" />
          <Field label="Signature" />
          <Field label="Notes" className="col-span-2 @min-[560px]:col-span-4" />
        </div>
      </section>

      <footer data-testid="plan-disclaimer" className="mt-auto border-t border-rule pt-2 text-xs text-ink-2">
        {PLAN_DISCLAIMER}
      </footer>
    </article>
  );
}

/** Where the report put people: its placement basis as a sentence. */
export function placementLine(basis: DrillReport["placement"]): string {
  if (basis === "occupied suites") return "They are placed in the suites CoStar does not list as available.";
  if (basis === "other rooms") {
    return "No suite on the plan is occupied on this floor, so they are placed in its other working rooms.";
  }
  return "The plan has no room to place them in.";
}

function diagramLabel(report: DrillReport): string {
  const blocked = report.scenario.blockedStair;
  const posts = report.wardenPosts.length;
  return (
    `Floor ${report.headcount.floor} plan: routes to ${report.openStairs.length === 1 ? "the open stair" : "the open stairs"}` +
    (blocked ? `, ${blocked.label} blocked` : "") +
    `, ${posts} warden ${posts === 1 ? "post" : "posts"}`
  );
}

function PlanSvg({ diagram, label }: { diagram: PlanDiagram; label: string }) {
  const { viewBox: v } = diagram;
  const halo = { paintOrder: "stroke" as const, stroke: "var(--paper)", strokeWidth: 0.35, strokeLinejoin: "round" as const };
  return (
    <svg
      data-testid="plan-diagram"
      viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`}
      className="h-auto w-full"
      role="img"
      aria-label={label}
    >
      <g aria-hidden>
        {diagram.rooms.map((room) => (
          <rect
            key={room.id}
            x={room.rect.x}
            y={room.rect.y}
            width={room.rect.w}
            height={room.rect.h}
            style={{
              fill: room.stair ? "var(--rule)" : "var(--paper)",
              stroke: room.blocked ? "var(--danger)" : "var(--ink-3)",
            }}
            fillOpacity={room.stair ? 0.5 : 1}
            strokeWidth={room.blocked ? 0.3 : 0.12}
          />
        ))}
      </g>
      <g aria-hidden style={{ stroke: "var(--ink-2)" }} strokeWidth="0.28" strokeLinecap="round" strokeOpacity="0.8">
        {diagram.routes.map((r) => (
          <line key={`${r.x1},${r.y1}-${r.x2},${r.y2}`} x1={r.x1} y1={r.y1} x2={r.x2} y2={r.y2} />
        ))}
      </g>
      <g aria-hidden className="font-sans" style={{ fill: "var(--ink-2)" }}>
        {diagram.rooms.map((room) => (
          <text key={room.id} x={room.labelX} y={room.labelY} fontSize={room.fontSize} textAnchor={room.anchor} style={halo}>
            {room.lines.map((line, i) => (
              <tspan key={i} x={room.labelX} dy={i === 0 ? 0 : room.lineHeight}>
                {line}
              </tspan>
            ))}
          </text>
        ))}
      </g>
      {diagram.bottleneck ? (
        <circle
          data-testid="plan-bottleneck-mark"
          aria-hidden
          cx={diagram.bottleneck.x}
          cy={diagram.bottleneck.y}
          r="1.6"
          fill="none"
          style={{ stroke: "var(--ink-1)" }}
          strokeWidth="0.15"
          strokeDasharray="0.5 0.35"
        />
      ) : null}
      {diagram.stairs.map((s) =>
        s.blocked ? (
          <g key={s.nodeId} data-testid="plan-blocked-stair" aria-hidden transform={`translate(${s.x} ${s.y})`}>
            <circle r="1" style={{ fill: "var(--paper)", stroke: "var(--danger)" }} strokeWidth="0.25" />
            <g style={{ stroke: "var(--danger)" }} strokeWidth="0.3" strokeLinecap="round">
              <line x1="-0.65" y1="-0.65" x2="0.65" y2="0.65" />
              <line x1="-0.65" y1="0.65" x2="0.65" y2="-0.65" />
            </g>
            <text x="1.5" y="0.4" fontSize="1" fontWeight="600" className="font-mono" style={{ fill: "var(--ink-1)", ...halo }}>
              BLOCKED
            </text>
          </g>
        ) : (
          <g key={s.nodeId} data-testid="plan-open-stair" aria-hidden transform={`translate(${s.x} ${s.y})`}>
            <circle r="0.9" style={{ fill: "var(--ink-1)" }} />
            {s.people > 0 ? (
              <text x="1.4" y="0.4" fontSize="1" fontWeight="600" className="font-mono" style={{ fill: "var(--ink-1)", ...halo }}>
                {`${s.people} IN`}
              </text>
            ) : null}
          </g>
        ),
      )}
      {diagram.wardens.map((w) => (
        <g key={w.id} data-testid="plan-warden-mark" aria-hidden transform={`translate(${w.x} ${w.y})`}>
          <path d="M 0 -0.95 L 0.95 0 L 0 0.95 L -0.95 0 Z" style={{ fill: "var(--paper)", stroke: "var(--ink-1)" }} strokeWidth="0.2" />
          <text x="1.2" y="-0.5" fontSize="1" fontWeight="600" className="font-mono" style={{ fill: "var(--ink-1)", ...halo }}>
            {w.id}
          </text>
        </g>
      ))}
    </svg>
  );
}

function LegendItem({ swatch, children }: { swatch: ReactNode; children: ReactNode }) {
  return (
    <li className="flex items-center gap-1.5">
      <svg aria-hidden viewBox="0 0 12 12" className="size-3">
        {swatch}
      </svg>
      {children}
    </li>
  );
}

function PlanTh({ children, right = false }: { children: ReactNode; right?: boolean }) {
  return (
    <th scope="col" className={`py-1 font-normal label-caps text-ink-3 ${right ? "text-right" : ""}`}>
      {children}
    </th>
  );
}

/** A blank for the director to fill in by hand. */
function Field({ label, className = "" }: { label: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      <span className="h-5 border-b border-ink-3" />
      <span className="text-xs text-ink-2">{label}</span>
    </div>
  );
}

function SheetSkeleton() {
  return (
    <div data-testid="plan-skeleton" className="print-sheet @container mx-auto flex flex-col gap-4 rounded-sm shadow-e-2">
      <Skeleton className="h-14 bg-rule" />
      <Skeleton className="h-12 bg-rule" />
      <div className="grid grid-cols-1 gap-5 @min-[560px]:grid-cols-[minmax(0,1fr)_272px]">
        <Skeleton className="h-80 bg-rule" />
        <div className="flex flex-col gap-4">
          <Skeleton className="h-16 bg-rule" />
          <Skeleton className="h-14 bg-rule" />
          <Skeleton className="h-24 bg-rule" />
        </div>
      </div>
      <Skeleton className="h-28 bg-rule" />
      <Skeleton className="h-32 bg-rule" />
    </div>
  );
}

function SheetMessage({ testId, title, body, action }: { testId: string; title: string; body: string; action: ReactNode }) {
  return (
    <div
      data-testid={testId}
      className="mx-auto flex max-w-xl flex-col items-center gap-3 rounded-md border border-border bg-surface-1 p-6 text-center"
    >
      <p className="label-caps text-text-3">Nothing to print</p>
      <p className="text-lg font-semibold text-text-1">{title}</p>
      <p className="text-sm break-words text-text-2">{body}</p>
      {action}
    </div>
  );
}
