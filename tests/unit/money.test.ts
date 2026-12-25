import { describe, expect, it } from 'vitest';
import { formatINR } from '@twiggy/shared';
import { computeTotals, dec, moneyToJson, round2, totalsToJson } from '@twiggy/core';

describe('money — computeTotals', () => {
  it('applies the documented pricing formula (₹25 delivery + ₹10 packaging + 5% tax)', () => {
    const t = computeTotals(100);
    expect(moneyToJson(t.subtotal)).toBe(100);
    expect(moneyToJson(t.deliveryFee)).toBe(25);
    expect(moneyToJson(t.packagingFee)).toBe(10);
    expect(moneyToJson(t.tax)).toBe(5);
    expect(moneyToJson(t.total)).toBe(140);
  });

  it('rounds tax and total to 2 decimals with half-up rounding', () => {
    const t = computeTotals(19.99);
    // 19.99 * 0.05 = 0.9995 → 1.00
    expect(moneyToJson(t.tax)).toBe(1);
    expect(moneyToJson(t.total)).toBe(55.99);
  });

  it('rounds fractional tax correctly on larger amounts', () => {
    const t = computeTotals('333.33');
    expect(moneyToJson(t.tax)).toBe(16.67); // 16.6665 → 16.67
    expect(moneyToJson(t.total)).toBe(385); // 333.33 + 25 + 10 + 16.67
  });

  it('uses decimal arithmetic (no floating point drift)', () => {
    const t = computeTotals('0.1');
    expect(moneyToJson(t.subtotal)).toBe(0.1);
    expect(t.tax.toFixed(2)).toBe('0.01'); // 0.005 → 0.01
    expect(moneyToJson(t.total)).toBe(35.11);
  });

  it('totalsToJson exposes plain numbers', () => {
    const json = totalsToJson(computeTotals(200));
    expect(json).toEqual({ subtotal: 200, deliveryFee: 25, packagingFee: 10, tax: 10, total: 245 });
  });

  it('round2 and dec behave consistently', () => {
    expect(dec('10.005').toFixed(2)).toBe('10.01'); // Decimal default rounding is half-up
    expect(round2(dec('2.345')).toString()).toBe('2.35');
    expect(round2(dec('2.344')).toString()).toBe('2.34');
  });

  it('formatINR formats whole rupees and paise', () => {
    expect(formatINR(385)).toContain('385');
    expect(formatINR(385)).not.toContain('.00');
    expect(formatINR(385.5)).toContain('385.50');
    expect(formatINR(Number.NaN)).toBe('₹0');
  });
});
