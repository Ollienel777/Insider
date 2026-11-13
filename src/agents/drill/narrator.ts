// The drill narrator (SPEC §4.4): one structured call per drill, a scenario
// paragraph and three recommendations. It is told the drill's facts
// (src/drill/facts.ts) and nothing else. In fake mode, on a timeout or on a
// failure, the narrative recorded for exactly those facts answers, and the
// answer says so.
import { structuredCall, type StructuredCallOptions } from "@/adapters/llm";
import { DrillReport as DrillNarrative } from "@/domain";
import type { DrillFacts } from "@/drill";
import { loadDrillRecording, matchNarrative, NoNarrativeError } from "./recorded";

export interface NarrativeAnswer {
  narrative: DrillNarrative;
  /** True when a recorded narrative answered, not a live model. */
  recorded: boolean;
  reason?: "fake mode" | "timeout" | "error";
  /** The recorded narrative's id, when one answered. */
  recording?: string;
}

export interface NarrateOptions {
  /** Test seams for structuredCall. */
  selection?: StructuredCallOptions<DrillNarrative>["selection"];
  timeoutMs?: number;
  fixturesDir?: string;
}

export const NARRATOR_PROMPT_HEAD = "You write the scenario for a building's evacuation drill plan.";

export function narratorSystemPrompt(): string {
  return `${NARRATOR_PROMPT_HEAD}

The reader is the building's fire safety director. You get the drill's facts
as JSON. Write one paragraph of at most four sentences that says who is on
the floor and where, which stair the drill blocks and why, how long the floor
takes to get into a stair against the time with every stair open, and where
people queue. Then give exactly three recommendations, one sentence each,
naming a room, door id or stair from the facts.

Use only the numbers, rooms, doors and stairs in the facts; never invent one
and never round. Times are seconds. When "allClear" is false, say how many
cannot reach a stair, and never say the floor clears. Plain words, present
tense, sentence case, no exclamation marks.

A zone's "rerouted" is how many of its people would use the blocked stair
with every stair open. Only those need turning toward an open stair; never
say a zone with "rerouted" 0 must be turned, and turn every zone whose
"rerouted" is above 0. The bottleneck is a room, and its "peakQueue",
"waitS" and "throughput" are the whole room's: state them as the room's.`;
}

export function narratorMessages(facts: DrillFacts) {
  return [
    { role: "system", content: narratorSystemPrompt() },
    { role: "user", content: JSON.stringify(facts) },
  ];
}

/** Narrates one drill. Throws `NoNarrativeError` when the fake must answer and nothing is recorded for these facts. */
export async function narrateDrill(facts: DrillFacts, options: NarrateOptions = {}): Promise<NarrativeAnswer> {
  let recording: string | undefined;
  const fake = async () => {
    const file = await loadDrillRecording(facts.buildingId, options.fixturesDir);
    const found = file ? matchNarrative(file, facts) : null;
    if (!found) throw new NoNarrativeError(`no recorded narrative for this drill of "${facts.buildingId}", floor ${facts.floor}`);
    recording = found.id;
    return found.narrative;
  };
  const answer = await structuredCall(DrillNarrative, narratorMessages(facts), {
    fake,
    name: "drill_narrative",
    role: "fast",
    selection: options.selection,
    timeoutMs: options.timeoutMs,
  });
  return {
    narrative: answer.value,
    recorded: answer.recorded,
    ...(answer.reason && { reason: answer.reason }),
    ...(recording && { recording }),
  };
}
