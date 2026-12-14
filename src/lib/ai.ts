import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { decrypt } from "./secret";
import type { Organisation } from "@/db/schema";

export const MODEL = "claude-opus-5-5";

/** Each business brings its own Anthropic API key; AI is off until they add one. */
export function aiClientFor(org: Organisation): Anthropic | null {
  if (!org.anthropicKeyEnc) return null;
  return new Anthropic({ apiKey: decrypt(org.anthropicKeyEnc) });
}

/**
 * One Claude call, streamed so long answers don't time out. If Claude's safety
 * checks decline, the API retries on a fallback model in the same call.
 */
export async function ask(client: Anthropic, system: string, prompt: string, maxTokens = 32000): Promise<string> {
  const stream = client.beta.messages.stream({
    model: MODEL,
    max_tokens: maxTokens,
    thinking: { type: "adaptive" },
    output_config: { effort: "high" },
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    messages: [{ role: "user", content: prompt }],
  });
  const msg = await stream.finalMessage();
  if (msg.stop_reason === "refusal") throw new Error("Claude declined to write this. Try rewording the job notes.");
  const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("\n").trim();
  if (!text) throw new Error("Claude returned no text. Try again.");
  return text;
}

export function aiErrorMessage(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return "The Anthropic API key was rejected. Check it in Settings.";
  if (e instanceof Anthropic.RateLimitError) return "Claude is busy (rate limit). Try again in a minute.";
  if (e instanceof Anthropic.APIConnectionError) return "Couldn't reach Claude. Check the internet connection.";
  if (e instanceof Anthropic.APIError) return `Claude error: ${e.message}`;
  return (e as Error)?.message ?? "Something went wrong.";
}

export const SWMS_SYSTEM = `You write Safe Work Method Statements (SWMS) for Australian roofing, cladding and guttering crews.
Follow the structure expected under the WHS Regulations 2011 (Qld) and Safe Work Australia's SWMS guidance for high risk construction work.

Write in plain English that a roofer can read on a phone. Output Markdown with these sections, in order:
1. Job details (job number, client/site, address, work type, date prepared)
2. High risk construction work involved (tick list: work at height over 2 m, work on or near energised electrical installations, work near traffic/mobile plant, asbestos-containing materials, etc. Only those that apply.)
3. Work steps, hazards, risk level before controls, controls, risk level after controls: one table row per step, from site set-up to pack-up and clean-up.
4. PPE required
5. Plant, tools and equipment
6. Emergency and rescue plan (including fall-arrest rescue)
7. Permits, licences and competencies
8. Monitoring and review: how the supervisor checks the controls are working

Use the hierarchy of controls: elimination, substitution, isolation, engineering, administrative, PPE.
Where the job notes don't give a fact you need (roof pitch, edge protection, power lines), write a clear [CHECK ON SITE: ...] placeholder instead of guessing.
End with the line: "This SWMS must be reviewed on site by the supervisor before work starts."`;
