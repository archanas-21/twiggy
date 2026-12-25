import { PrismaClient, Prisma } from '@prisma/client';

const globalForPrisma = globalThis as unknown as { __twiggyPrisma?: PrismaClient };

export function getPrisma(): PrismaClient {
  if (!globalForPrisma.__twiggyPrisma) {
    globalForPrisma.__twiggyPrisma = new PrismaClient({
      log: process.env.PRISMA_LOG === '1' ? ['query', 'warn', 'error'] : ['warn', 'error'],
    });
  }
  return globalForPrisma.__twiggyPrisma;
}

/** Lazy proxy so importing this module never constructs a client before env is ready. */
export const prisma: PrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop) {
    const client = getPrisma() as unknown as Record<string | symbol, unknown>;
    const value = client[prop];
    return typeof value === 'function' ? (value as (...a: unknown[]) => unknown).bind(client) : value;
  },
});

export async function disconnectPrisma(): Promise<void> {
  if (globalForPrisma.__twiggyPrisma) {
    await globalForPrisma.__twiggyPrisma.$disconnect();
    globalForPrisma.__twiggyPrisma = undefined;
  }
}

export { Prisma };
export type { PrismaClient };
export type {
  User,
  UserProfile,
  Address,
  Restaurant,
  Dish,
  Cart,
  CartItem,
  Order,
  OrderItem,
  OrderConfirmation,
  Conversation,
  Message,
  UserPreference,
  OrderStatusHistory,
  EvaluationRun,
  EvaluationResult,
} from '@prisma/client';

export const Decimal = Prisma.Decimal;
export type DecimalLike = Prisma.Decimal;
