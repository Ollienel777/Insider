// The key never reaches the log or a response (#30): a provider error that
// echoes the key back, on the adapter and through the crew and Chief routes.
// The key here is fake. Nothing here reaches the network.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { POST as postChief } from "@/app/api/chief/route";
import { POST as postCrew } from "@/app/api/crew/route";
import { REDACTED, redactSecrets, selectChatModel, structuredCall } from "./index";

const FAKE_KEY = "sk-ant-api03-FAKEKEYfortests0123456789abcdefghijklmnop-AAAA";
const OTHER_SHAPE = "sk-ant-admin01-AnotherFakeKey_9876543210";

/** Every line the app wrote to the console during a test. */
function captureConsole() {
  const lines: string[] = [];
  for (const level of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
      lines.push(args.map((a) => (a instanceof Error ? `${a.message}\n${a.stack}` : typeof a === "string" ? a : JSON.stringify(a))).join(" "));
    });
  }
  return lines;
}

/** A provider failure whose message carries the key, as a proxy echoing the request might. */
const leakyError = () => new Error(`401 invalid x-api-key: ${FAKE_KEY} (headers: {"x-api-key":"${FAKE_KEY}"})`);

describe("redactSecrets", () => {
  it("replaces the environment's key, and anything shaped like an Anthropic key", () => {
    const env = { ANTHROPIC_API_KEY: FAKE_KEY };
    const out = redactSecrets(`a ${FAKE_KEY} b ${OTHER_SHAPE} c`, env);
    expect(out).toBe(`a ${REDACTED} b ${REDACTED} c`);
    // A key of another shape is still caught by its value.
    expect(redactSecrets("key=plain-secret-value-1234", { ANTHROPIC_API_KEY: "plain-secret-value-1234" })).toBe(`key=${REDACTED}`);
    expect(redactSecrets("nothing to hide", env)).toBe("nothing to hide");
  });
});

describe("a provider error that carries the key", () => {
  let lines: string[];
  beforeEach(() => {
    lines = captureConsole();
    for (const name of ["HEIST_MODE", "LLM_MODE", "LLM_PROVIDER", "ANTHROPIC_BASE_URL", "ANTHROPIC_API_URL"]) vi.stubEnv(name, "");
    vi.stubEnv("LLM_MODE", "live");
    vi.stubEnv("ANTHROPIC_API_KEY", FAKE_KEY);
    vi.stubEnv("LLM_TIMEOUT_MS", "2000");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("structuredCall: the recorded answer stands in, and neither the log nor the answer holds the key", async () => {
    const create = async () => {
      throw leakyError();
    };
    const selection = selectChatModel("fast", process.env, {
      createAnthropicClient: () => ({ messages: { create }, beta: { messages: { create } } }) as never,
    });
    expect(selection.mode).toBe("live");
    const answer = await structuredCall(z.object({ say: z.string() }), "hello", { fake: { say: "recorded" }, selection });
    expect(answer).toEqual({ value: { say: "recorded" }, recorded: true, reason: "error" });
    expect(lines.join("\n")).toContain("the recorded answer stands in");
    expect(lines.join("\n")).toContain(REDACTED);
    expect(lines.join("\n")).not.toContain(FAKE_KEY);
    expect(lines.join("\n")).not.toMatch(/sk-ant-/);
    expect(JSON.stringify(answer)).not.toContain(FAKE_KEY);
  });

  it("POST /api/crew and /api/chief, on a network that fails with the key in its message: 200, recorded, and no key anywhere", async () => {
    const fetch = vi.fn(async () => {
      throw leakyError();
    });
    vi.stubGlobal("fetch", fetch);

    const crew = await postCrew(
      new Request("http://localhost/api/crew", {
        method: "POST",
        body: JSON.stringify({ buildingId: "F1", order: "Go in through the dock, wait for the 2 am round to pass, take the records room." }),
      }),
    );
    const chief = await postChief(
      new Request("http://localhost/api/chief", {
        method: "POST",
        body: JSON.stringify({
          buildingId: "F1",
          transition: { turn: 1, from: "calm", to: "alert", cause: { kind: "camera", id: "C2" } },
          lastKnownZone: "dock-corridor",
          guards: [{ id: "G1", zoneId: "main-corridor", intent: "converge" }],
          zones: [
            { id: "objective", name: "Records room" },
            { id: "dock-corridor", name: "Dock Corridor" },
            { id: "main-corridor", name: "Main Corridor" },
          ],
        }),
      }),
    );
    expect(fetch).toHaveBeenCalled();
    for (const response of [crew, chief]) {
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).not.toContain(FAKE_KEY);
      expect(text).not.toMatch(/sk-ant-/);
      expect(JSON.parse(text)).toMatchObject({ recorded: true, reason: "error", fallback: { service: "llm" } });
    }
    expect(lines.join("\n")).not.toContain(FAKE_KEY);
    expect(lines.join("\n")).not.toMatch(/sk-ant-/);
  }, 20_000);
});
