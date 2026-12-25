import { describe, expect, it } from 'vitest';
import {
  combinedEtaMinutes,
  dishEtaMinutes,
  etaMinutesFor,
  haversineKm,
  prepEstimateMinutes,
  travelMinutes,
} from '@twiggy/core';

describe('geo — haversineKm', () => {
  it('returns 0 for identical points', () => {
    expect(haversineKm({ lat: 12.9716, lng: 77.5946 }, { lat: 12.9716, lng: 77.5946 })).toBe(0);
  });

  it('computes a realistic Bengaluru → Chennai great-circle distance (~290 km)', () => {
    const km = haversineKm({ lat: 12.9716, lng: 77.5946 }, { lat: 13.0827, lng: 80.2707 });
    expect(km).toBeGreaterThan(280);
    expect(km).toBeLessThan(300);
  });

  it('is symmetric and scales with small offsets (~1.11 km per 0.01° latitude)', () => {
    const a = { lat: 12.97, lng: 77.59 };
    const b = { lat: 12.98, lng: 77.59 };
    expect(haversineKm(a, b)).toBe(haversineKm(b, a));
    expect(haversineKm(a, b)).toBeGreaterThan(1.0);
    expect(haversineKm(a, b)).toBeLessThan(1.2);
  });
});

describe('geo — ETA formula (prep + travel + buffer)', () => {
  it('travelMinutes has a 4 minute floor and scales at 20 km/h', () => {
    expect(travelMinutes(0)).toBe(4);
    expect(travelMinutes(1)).toBe(4); // 3 min → floor 4
    expect(travelMinutes(2)).toBe(6); // 6 min
    expect(travelMinutes(10)).toBe(30);
    expect(travelMinutes(11)).toBe(33); // ceil(33)
  });

  it('travelMinutes respects a custom speed', () => {
    expect(travelMinutes(10, 40)).toBe(15);
    expect(travelMinutes(0, 40)).toBe(4);
  });

  it('etaMinutesFor = prep + travel + dispatch buffer (3)', () => {
    expect(etaMinutesFor(15, 10)).toBe(48); // 15 + 30 + 3
    expect(etaMinutesFor(10, 0)).toBe(17); // 10 + 4 + 3
    expect(dishEtaMinutes(20, 5)).toBe(38); // 20 + ceil(15) + 3
  });

  it('never ignores the travel component, even for very short distances', () => {
    expect(etaMinutesFor(5, 0.01)).toBe(12); // 5 + 4 + 3
    expect(etaMinutesFor(5, 0.01)).toBeGreaterThan(5);
  });

  it('combinedEtaMinutes uses the slowest prep time in the order', () => {
    expect(combinedEtaMinutes([10, 25, 15], 10)).toBe(58); // 25 + 30 + 3
    expect(combinedEtaMinutes([], 0)).toBe(22); // default prep 15 + 4 + 3
  });

  it('prepEstimateMinutes averages the menu and defaults to 15', () => {
    expect(prepEstimateMinutes([10, 20, 30])).toBe(20);
    expect(prepEstimateMinutes([])).toBe(15);
  });
});
