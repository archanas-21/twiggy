import { Prisma } from '@twiggy/database';
import { config, type AppConfig } from '@twiggy/config';

/** decimal.js instance used for all monetary arithmetic. Never use floats for money. */
export type Money = Prisma.Decimal;

export function dec(value: string | number | Prisma.Decimal): Money {
  return new Prisma.Decimal(value);
}

export function round2(value: Money): Money {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function moneyToJson(value: Money): number {
  return Number(value.toFixed(2));
}

export interface OrderTotals {
  subtotal: Money;
  deliveryFee: Money;
  packagingFee: Money;
  tax: Money;
  total: Money;
}

export interface OrderTotalsJson {
  subtotal: number;
  deliveryFee: number;
  packagingFee: number;
  tax: number;
  total: number;
}

/**
 * Documented pricing formula (all values are INR, computed with Decimal):
 *   subtotal     = Σ (dish price × quantity)
 *   deliveryFee  = DELIVERY_FEE (default ₹25)
 *   packagingFee = PACKAGING_FEE (default ₹10)
 *   tax          = round2(subtotal × TAX_RATE) (default 5% GST on food)
 *   total        = subtotal + deliveryFee + packagingFee + tax
 */
export function computeTotals(subtotalInput: string | number | Prisma.Decimal, cfg: AppConfig = config): OrderTotals {
  const subtotal = round2(dec(subtotalInput));
  const deliveryFee = round2(dec(cfg.deliveryFee));
  const packagingFee = round2(dec(cfg.packagingFee));
  const tax = round2(subtotal.mul(cfg.taxRate));
  const total = round2(subtotal.add(deliveryFee).add(packagingFee).add(tax));
  return { subtotal, deliveryFee, packagingFee, tax, total };
}

export function totalsToJson(t: OrderTotals): OrderTotalsJson {
  return {
    subtotal: moneyToJson(t.subtotal),
    deliveryFee: moneyToJson(t.deliveryFee),
    packagingFee: moneyToJson(t.packagingFee),
    tax: moneyToJson(t.tax),
    total: moneyToJson(t.total),
  };
}
