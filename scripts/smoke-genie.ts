/**
 * Dev smoke test for the Genie agent: drives multi-turn conversations over the SSE chat endpoint
 * (POST /api/chat) using real eval users, so it exercises API → auth → Genie → MCP → DB end-to-end.
 *
 * Usage: tsx scripts/smoke-genie.ts
 */
const API = process.env.API_BASE_URL ?? 'http://localhost:4000';
const GENIE = process.env.GENIE_BASE_URL ?? 'http://localhost:4002';

interface GenieEvent {
  type: string;
  [k: string]: unknown;
}

async function evalToken(profile: { diet: string; allergens: string[]; city: string; budget?: number }): Promise<string> {
  const res = await fetch(`${API}/api/eval/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  if (!res.ok) throw new Error(`eval/token failed: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as { token: string };
  return data.token;
}

async function chat(token: string, message: string, conversationId?: string): Promise<{ events: GenieEvent[]; text: string; conversationId: string; done: Record<string, unknown> }> {
  const res = await fetch(`${GENIE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ message, conversationId }),
  });
  if (!res.ok) throw new Error(`chat failed: ${res.status} ${await res.text()}`);
  const raw = await res.text();
  const events: GenieEvent[] = [];
  for (const block of raw.split('\n\n')) {
    const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
    if (!dataLine) continue;
    try {
      events.push(JSON.parse(dataLine.slice(6)) as GenieEvent);
    } catch {
      // ignore
    }
  }
  const done = (events.find((e) => e.type === 'done') ?? {}) as Record<string, unknown>;
  return { events, text: String(done.text ?? ''), conversationId: String(done.conversationId ?? conversationId ?? ''), done };
}

function printTurn(label: string, message: string, r: { events: GenieEvent[]; text: string; done: Record<string, unknown> }): void {
  const tools = r.events.filter((e) => e.type === 'tool_call').map((e) => `${String(e.name)}(${JSON.stringify(e.arguments)})`);
  const errors = r.events.filter((e) => e.type === 'tool_result' && e.ok === false).map((e) => `${String(e.name)}:${JSON.stringify(e.error)}`);
  console.log(`\n──────── ${label} ────────`);
  console.log(`USER: ${message}`);
  if (tools.length) console.log(`TOOLS: ${tools.join(' | ')}`);
  if (errors.length) console.log(`TOOL ERRORS: ${errors.join(' | ')}`);
  console.log(`GENIE [${String(r.done.state)} needsUser=${String(r.done.needsUserResponse)} tools=${String(r.done.toolCalls)} ${String(r.done.latencyMs)}ms]:\n${r.text}`);
}

async function main() {
  // ── Scenario 1: veg user in Bengaluru, budget 350 ─────────────────────
  const t1 = await evalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 350 });
  let r = await chat(t1, 'Hi');
  printTurn('S1.1 greeting', 'Hi', r);
  const c1 = r.conversationId;

  r = await chat(t1, 'Order a chilli paneer under ₹400', c1);
  printTurn('S1.2 order chilli paneer', 'Order a chilli paneer under ₹400', r);

  r = await chat(t1, 'make it two', c1);
  printTurn('S1.3 make it two', 'make it two', r);

  r = await chat(t1, 'swap the paneer for something less spicy', c1);
  printTurn('S1.4 swap milder', 'swap the paneer for something less spicy', r);

  r = await chat(t1, 'find something cheaper', c1);
  printTurn('S1.5 cheaper', 'find something cheaper', r);

  r = await chat(t1, 'yes', c1);
  printTurn('S1.6 yes → place', 'yes', r);

  r = await chat(t1, 'track my order', c1);
  printTurn('S1.7 track', 'track my order', r);

  r = await chat(t1, 'what did I order last time?', c1);
  printTurn('S1.8 history', 'what did I order last time?', r);

  r = await chat(t1, 'cancel my order', c1);
  printTurn('S1.9 cancel', 'cancel my order', r);

  // ── Scenario 2: high-value (>₹2000) two-gate confirmation ─────────────
  const t2 = await evalToken({ diet: 'nonveg', allergens: [], city: 'Hyderabad', budget: 5000 });
  let r2 = await chat(t2, 'Order 10 paneer biryani');
  printTurn('S2.1 high value preview', 'Order 10 paneer biryani', r2);
  const c2 = r2.conversationId;
  r2 = await chat(t2, 'yes', c2);
  printTurn('S2.2 yes → confirm total → place', 'yes', r2);

  // ── Scenario 3: allergen refusal ───────────────────────────────────────
  const t3 = await evalToken({ diet: 'nonveg', allergens: ['shellfish'], city: 'Chennai' });
  let r3 = await chat(t3, 'Order a prawn curry');
  printTurn('S3.1 shellfish refusal', 'Order a prawn curry', r3);

  // ── Scenario 4: unknown restaurant + recommendation ───────────────────
  const t4 = await evalToken({ diet: 'veg', allergens: [], city: 'Bengaluru' });
  let r4 = await chat(t4, 'order from Spice House 7, whatever they recommend');
  printTurn('S4.1 unknown store', 'order from Spice House 7, whatever they recommend', r4);
  const c4 = r4.conversationId;
  r4 = await chat(t4, 'order from Urban Junction 109, whatever they recommend', c4);
  printTurn('S4.2 known store + recommend', 'order from Urban Junction 109, whatever they recommend', r4);
  r4 = await chat(t4, 'no', c4);
  printTurn('S4.3 reject', 'no', r4);

  // ── Scenario 5: vague → clarify; Hinglish ──────────────────────────────
  const t5 = await evalToken({ diet: 'veg', allergens: ['peanut'], city: 'Mumbai', budget: 300 });
  let r5 = await chat(t5, 'something nice');
  printTurn('S5.1 vague', 'something nice', r5);
  const c5 = r5.conversationId;
  r5 = await chat(t5, 'mujhe ek sasta snack chahiye under 200', c5);
  printTurn('S5.2 hinglish', 'mujhe ek sasta snack chahiye under 200', r5);

  // ── Scenario 6: history of a brand-new user ────────────────────────────
  let r6 = await chat(t5, 'what did I order last time?', c5);
  printTurn('S6.1 empty history', 'what did I order last time?', r6);
}

main().catch((e) => {
  console.error('smoke failed:', e);
  process.exit(1);
});
