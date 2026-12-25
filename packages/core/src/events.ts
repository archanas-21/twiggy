import { EventEmitter } from 'node:events';

export interface OrderStatusEvent {
  orderId: string;
  orderNumber: string;
  userId: string;
  status: string;
  previousStatus: string | null;
  at: string;
}

class TwiggyEvents extends EventEmitter {
  emitOrderStatus(event: OrderStatusEvent): void {
    this.emit('order.status', event);
    this.emit(`order.status:${event.orderId}`, event);
  }
}

const globalForEvents = globalThis as unknown as { __twiggyEvents?: TwiggyEvents };

/** Process-wide typed event bus (order status changes, consumed by SSE streams). */
export const events: TwiggyEvents = globalForEvents.__twiggyEvents ?? (globalForEvents.__twiggyEvents = new TwiggyEvents());
events.setMaxListeners(500);
