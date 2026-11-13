// POST /api/drill/narrative: the drill narrator (SPEC §4.4). The body is
// `{facts}`, the drill's numbers and room names (src/drill/facts.ts), checked
// against a strict schema, so no node, coordinate or edge can arrive here.
// Answers `NarrativeAnswer`.
import { narrateDrill, NoNarrativeError } from "@/agents/drill";
import { DrillFacts } from "@/drill";

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "the body must be JSON: {facts}" }, { status: 400 });
  }
  const parsed = DrillFacts.safeParse((body as { facts?: unknown } | null)?.facts);
  if (!parsed.success) {
    return Response.json({ error: `the facts do not fit the schema: ${parsed.error.issues[0]?.message ?? "invalid"}` }, { status: 400 });
  }
  try {
    return Response.json(await narrateDrill(parsed.data));
  } catch (error) {
    if (error instanceof NoNarrativeError) return Response.json({ error: error.message }, { status: 404 });
    const message = error instanceof Error ? error.message : String(error);
    return Response.json({ error: `the narrator could not answer: ${message}` }, { status: 500 });
  }
}
