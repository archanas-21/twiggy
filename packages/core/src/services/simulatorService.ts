import { prisma } from '@twiggy/database';
import { config } from '@twiggy/config';
import { ACTIVE_ORDER_STATUSES, type OrderStatus } from '@twiggy/shared';
import { events } from '../events';

interface SimStep {
  status: OrderStatus;
  /** Fraction of the order's ETA at which this status is reached (in simulated time). */
  frac: number;
  column: 'acceptedAt' | 'preparingAt' | 'outForDeliveryAt' | 'deliveredAt';
  note: string;
}

const FLOW: SimStep[] = [
  { status: 'ACCEPTED', frac: 0.06, column: 'acceptedAt', note: 'Restaurant accepted the order' },
  { status: 'PREPARING', frac: 0.22, column: 'preparingAt', note: 'Kitchen started preparing the food' },
  { status: 'OUT_FOR_DELIVERY', frac: 0.55, column: 'outForDeliveryAt', note: 'Rider picked up the order' },
  { status: 'DELIVERED', frac: 1.0, column: 'deliveredAt', note: 'Order delivered' },
];

const STATUS_ORDER: OrderStatus[] = ['PLACED', ...FLOW.map((f) => f.status)];

let timer: NodeJS.Timeout | null = null;
let ticking = false;
let lastTickAt: Date | null = null;
let lastError: string | null = null;
let ticks = 0;

export interface SimulatorStatus {
  enabled: boolean;
  running: boolean;
  tickMs: number;
  speedup: number;
  ticks: number;
  lastTickAt: string | null;
  lastError: string | null;
}

export function getSimulatorStatus(): SimulatorStatus {
  return {
    enabled: config.simEnabled,
    running: timer !== null,
    tickMs: config.orderSimTickMs,
    speedup: config.orderSimSpeedup,
    ticks,
    lastTickAt: lastTickAt?.toISOString() ?? null,
    lastError,
  };
}

/**
 * Advance one active order according to its simulated clock. Each transition is a guarded
 * `updateMany where status = <previous>` so it never overwrites a concurrent cancellation.
 */
async function advanceOrder(order: {
  id: string;
  orderNumber: string;
  userId: string;
  status: string;
  placedAt: Date;
  etaMinutes: number;
}, now: Date): Promise<number> {
  const speedup = Math.max(1, config.orderSimSpeedup);
  const simulatedElapsedMin = ((now.getTime() - order.placedAt.getTime()) / 60_000) * speedup;
  const progress = order.etaMinutes > 0 ? simulatedElapsedMin / order.etaMinutes : 1;

  let currentIdx = STATUS_ORDER.indexOf(order.status as OrderStatus);
  if (currentIdx < 0 || currentIdx >= STATUS_ORDER.length - 1) return 0; // CANCELLED / DELIVERED / unknown

  let transitions = 0;
  for (let stepIdx = 0; stepIdx < FLOW.length; stepIdx++) {
    const step = FLOW[stepIdx];
    if (stepIdx < currentIdx) continue;
    if (progress < step.frac) break;

    const prevStatus = STATUS_ORDER[stepIdx];
    const at = new Date(order.placedAt.getTime() + (step.frac * order.etaMinutes * 60_000) / speedup);
    const stamp = at.getTime() > now.getTime() ? now : at;

    const data: Record<string, unknown> = { status: step.status };
    data[step.column] = stamp;

    const res = await prisma.order.updateMany({
      where: { id: order.id, status: prevStatus },
      data,
    });
    if (res.count !== 1) break; // status changed concurrently (e.g. cancelled) — stop touching it

    await prisma.orderStatusHistory.create({
      data: { orderId: order.id, status: step.status, note: step.note, createdAt: stamp },
    });
    events.emitOrderStatus({
      orderId: order.id,
      orderNumber: order.orderNumber,
      userId: order.userId,
      status: step.status,
      previousStatus: prevStatus,
      at: stamp.toISOString(),
    });
    transitions += 1;
    currentIdx = stepIdx + 1;
  }
  return transitions;
}

/** One simulator pass over all active orders. Exported for tests. */
export async function runSimulatorTick(now: Date = new Date()): Promise<{ scanned: number; transitions: number }> {
  const active = await prisma.order.findMany({
    where: { status: { in: [...ACTIVE_ORDER_STATUSES] } },
    select: { id: true, orderNumber: true, userId: true, status: true, placedAt: true, etaMinutes: true },
    take: 200,
  });
  let transitions = 0;
  for (const order of active) {
    try {
      transitions += await advanceOrder(order, now);
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
  }
  return { scanned: active.length, transitions };
}

async function tick(): Promise<void> {
  if (ticking) return;
  ticking = true;
  try {
    await runSimulatorTick();
    ticks += 1;
    lastTickAt = new Date();
    lastError = null;
  } catch (err) {
    lastError = err instanceof Error ? err.message : String(err);
  } finally {
    ticking = false;
  }
}

export function startSimulator(): void {
  if (!config.simEnabled || timer) return;
  timer = setInterval(() => {
    void tick();
  }, config.orderSimTickMs);
  timer.unref?.();
  lastError = null;
}

export function stopSimulator(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

export function isSimulatorRunning(): boolean {
  return timer !== null;
}
