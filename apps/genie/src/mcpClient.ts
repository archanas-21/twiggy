import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { config } from '@twiggy/config';
import type { GenieEvent, McpError, ToolCallResult, ToolTraceEntry } from './types';

/**
 * Genie's MCP client. Every ordering action (search, menu, cart, preview, order, tracking,
 * cancellation) goes through a real MCP Streamable HTTP session that forwards the END USER's
 * JWT, so the MCP server enforces identity, safety and confirmation rules server-side.
 */
export class GenieMcp {
  private client: Client | null = null;
  private transport: StreamableHTTPClientTransport | null = null;
  private seq = 0;
  readonly trace: ToolTraceEntry[] = [];

  constructor(private readonly token: string, private readonly emit: (e: GenieEvent) => void) {}

  async connect(): Promise<void> {
    this.transport = new StreamableHTTPClientTransport(new URL(`${config.mcpBaseUrl}/mcp`), {
      requestInit: { headers: { Authorization: `Bearer ${this.token}` } },
    });
    this.client = new Client({ name: 'twiggy-genie', version: '1.0.0' });
    await this.client.connect(this.transport);
  }

  async close(): Promise<void> {
    try {
      await this.client?.close();
    } catch {
      // ignore close errors
    }
  }

  async listTools() {
    if (!this.client) throw new Error('MCP client is not connected');
    return this.client.listTools();
  }

  async call<T = Record<string, unknown>>(name: string, args: Record<string, unknown> = {}): Promise<ToolCallResult<T>> {
    if (!this.client) throw new Error('MCP client is not connected');
    const id = `tc_${++this.seq}`;
    const started = Date.now();
    this.emit({ type: 'tool_call', id, name, arguments: args });

    let payload: Record<string, unknown>;
    let isError = false;
    try {
      const res = (await this.client.callTool({ name, arguments: args })) as {
        isError?: boolean;
        structuredContent?: Record<string, unknown>;
        content?: { type: string; text?: string }[];
      };
      isError = Boolean(res.isError);
      if (res.structuredContent) {
        payload = res.structuredContent;
      } else {
        const text = res.content?.find((c) => c.type === 'text')?.text ?? '{}';
        try {
          payload = JSON.parse(text) as Record<string, unknown>;
        } catch {
          payload = { ok: !isError, raw: text };
        }
      }
    } catch (e) {
      const latencyMs = Date.now() - started;
      const error: McpError = {
        code: 'MCP_TRANSPORT_ERROR',
        message: e instanceof Error ? e.message : 'The ordering service is unreachable. Please try again.',
      };
      this.trace.push({ id, name, arguments: args, ok: false, latencyMs, error });
      this.emit({ type: 'tool_result', id, name, ok: false, latencyMs, error });
      return { ok: false, data: { ok: false, error } as unknown as T, error, latencyMs };
    }

    const latencyMs = Date.now() - started;
    if (isError || payload.ok === false) {
      const rawErr = (payload.error as Partial<McpError> | undefined) ?? {};
      const error: McpError = {
        code: rawErr.code ?? 'TOOL_ERROR',
        message: rawErr.message ?? 'The tool call failed.',
        details: rawErr.details,
      };
      this.trace.push({ id, name, arguments: args, ok: false, latencyMs, error });
      this.emit({ type: 'tool_result', id, name, ok: false, latencyMs, error: { code: error.code, message: error.message } });
      return { ok: false, data: payload as unknown as T, error, latencyMs };
    }

    this.trace.push({ id, name, arguments: args, ok: true, latencyMs });
    this.emit({ type: 'tool_result', id, name, ok: true, latencyMs, summary: summarizeResult(name, payload) });
    return { ok: true, data: payload as unknown as T, latencyMs };
  }
}

/** Compact, human-readable summary of a tool result for the UI tool-trace panel. */
export function summarizeResult(name: string, payload: Record<string, unknown>): string {
  const p = payload as Record<string, any>;
  switch (name) {
    case 'search_restaurants':
      return `${p.count ?? 0} of ${p.total ?? 0} restaurant(s) in ${p.city ?? 'all cities'}`;
    case 'get_menu':
      return `${p.dish_count ?? 0} dishes (${p.safe_dish_count ?? 0} safe) at ${p.restaurant?.name ?? 'restaurant'}`;
    case 'add_to_cart':
      return String(p.message ?? 'Cart updated');
    case 'view_cart':
      return p.empty
        ? 'Cart is empty'
        : `${p.itemCount ?? 0} item(s) in cart · total ₹${p.totals?.total ?? 0}`;
    case 'preview_order':
      return p.requires_extra_confirmation
        ? `Extra confirmation required · total ₹${p.totals?.total ?? 0} is above ₹${p.high_value_threshold ?? 2000}`
        : `Confirmation ID issued · total ₹${p.totals?.total ?? 0} · ETA ${p.eta_minutes} min`;
    case 'place_order':
      return `Order ${p.order?.orderNumber ?? ''} placed · total ₹${p.order?.totals?.total ?? 0}`;
    case 'track_order':
      return String(p.note ?? `Order ${p.order?.orderNumber ?? ''}: ${p.order?.status ?? ''}`);
    case 'cancel_order':
      return String(p.message ?? 'Order cancelled');
    default:
      return 'ok';
  }
}
