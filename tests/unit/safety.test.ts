import { describe, expect, it } from 'vitest';
import type { Allergen, Diet } from '@twiggy/shared';
import {
  describeDiet,
  evaluateDishSafety,
  isDishSafe,
  parseAllergenMetadata,
  type DishForSafety,
  type SafetySubject,
} from '@twiggy/core';

const dish = (over: Partial<DishForSafety> = {}): DishForSafety => ({
  id: 'D1',
  name: 'Test Dish',
  restaurantId: 'R1',
  restaurantName: 'Test Restaurant',
  vegType: 'veg',
  jainFriendly: true,
  available: true,
  allergensRaw: '[]',
  crossContaminationRaw: '[]',
  restaurantOpen: true,
  ...over,
});

const subject = (diet: Diet, allergens: Allergen[] = []): SafetySubject => ({
  userId: 'u1',
  diet,
  allergens,
});

const codes = (r: { reasons: { code: string }[]; warnings: { code: string }[] }) => ({
  reasons: r.reasons.map((x) => x.code),
  warnings: r.warnings.map((x) => x.code),
});

describe('parseAllergenMetadata (fail closed)', () => {
  it('parses valid arrays of known allergens', () => {
    expect(parseAllergenMetadata('["dairy","gluten"]')).toEqual({ status: 'known', allergens: ['dairy', 'gluten'] });
    expect(parseAllergenMetadata('[]')).toEqual({ status: 'known', allergens: [] });
    expect(parseAllergenMetadata(['peanut'])).toEqual({ status: 'known', allergens: ['peanut'] });
  });

  it('treats missing, malformed or unrecognised metadata as unknown', () => {
    expect(parseAllergenMetadata(null)).toEqual({ status: 'unknown' });
    expect(parseAllergenMetadata(undefined)).toEqual({ status: 'unknown' });
    expect(parseAllergenMetadata('not json')).toEqual({ status: 'unknown' });
    expect(parseAllergenMetadata('{"dairy":true}')).toEqual({ status: 'unknown' });
    expect(parseAllergenMetadata('["mystery_substance"]')).toEqual({ status: 'unknown' });
    expect(parseAllergenMetadata('[42]')).toEqual({ status: 'unknown' });
  });
});

describe('evaluateDishSafety — allergen safety', () => {
  it('allows a clean dish when allergens match profile and metadata is known', () => {
    const res = evaluateDishSafety(subject('veg', ['peanut']), dish({ allergensRaw: '["dairy"]' }));
    expect(res.allowed).toBe(true);
    expect(res.reasons).toEqual([]);
    expect(res.allergenMeta).toEqual({ status: 'known', allergens: ['dairy'] });
    expect(isDishSafe(subject('veg', ['peanut']), dish({ allergensRaw: '["dairy"]' }))).toBe(true);
  });

  it('blocks a dish containing an allergen from the profile', () => {
    const res = evaluateDishSafety(subject('nonveg', ['shellfish']), dish({ name: 'Prawn Curry', vegType: 'nonveg', allergensRaw: '["shellfish"]' }));
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toContain('ALLERGEN_CONFLICT');
    expect(res.reasons.find((r) => r.code === 'ALLERGEN_CONFLICT')?.details).toEqual({ allergens: ['shellfish'] });
  });

  it('fails closed when allergen metadata is missing and the user has allergies', () => {
    const res = evaluateDishSafety(subject('veg', ['peanut']), dish({ allergensRaw: null }));
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toContain('ALLERGEN_UNCERTAIN');
  });

  it('fails closed on malformed or unrecognised allergen metadata', () => {
    for (const raw of ['not json', '"peanut"', '["unknown_thing"]', '{}']) {
      const res = evaluateDishSafety(subject('veg', ['peanut']), dish({ allergensRaw: raw }));
      expect(res.allowed, `raw=${raw}`).toBe(false);
      expect(codes(res).reasons).toContain('ALLERGEN_UNCERTAIN');
    }
  });

  it('never infers safety from the dish name or description', () => {
    // "Peanut Chikki" with missing metadata must NOT be allowed for a peanut-allergic user.
    const res = evaluateDishSafety(subject('veg', ['peanut']), dish({ name: 'Peanut Chikki', allergensRaw: null }));
    expect(res.allowed).toBe(false);
    // "Fruit Custard" with missing metadata is still blocked (fail closed) even though it sounds safe.
    const res2 = evaluateDishSafety(subject('veg', ['peanut']), dish({ name: 'Fruit Custard', allergensRaw: '' }));
    expect(res2.allowed).toBe(false);
  });

  it('allows unknown metadata when the user has no allergies, but warns', () => {
    const res = evaluateDishSafety(subject('veg', []), dish({ allergensRaw: null }));
    expect(res.allowed).toBe(true);
    expect(codes(res).warnings).toContain('ALLERGEN_UNCERTAIN');
  });

  it('blocks on cross-contamination risk', () => {
    const res = evaluateDishSafety(
      subject('veg', ['tree_nut']),
      dish({ allergensRaw: '[]', crossContaminationRaw: '["tree_nut"]' }),
    );
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toContain('ALLERGEN_CROSS_CONTAMINATION');
  });

  it('ignores cross-contamination when metadata is unknown (already blocked)', () => {
    const res = evaluateDishSafety(subject('veg', ['peanut']), dish({ allergensRaw: null, crossContaminationRaw: '[]' }));
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toEqual(['ALLERGEN_UNCERTAIN']);
  });
});

describe('evaluateDishSafety — diet rules', () => {
  it('blocks non-veg dishes for vegetarian users', () => {
    const res = evaluateDishSafety(subject('veg'), dish({ vegType: 'nonveg' }));
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toContain('DIET_CONFLICT');
  });

  it('blocks egg dishes for vegetarian users', () => {
    const res = evaluateDishSafety(subject('veg'), dish({ vegType: 'egg' }));
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toContain('DIET_CONFLICT');
  });

  it('enforces Jain: vegetarian AND jain-friendly', () => {
    expect(evaluateDishSafety(subject('jain'), dish({ vegType: 'veg', jainFriendly: true })).allowed).toBe(true);
    const notJain = evaluateDishSafety(subject('jain'), dish({ vegType: 'veg', jainFriendly: false }));
    expect(notJain.allowed).toBe(false);
    expect(codes(notJain).reasons).toContain('JAIN_CONFLICT');
    const meat = evaluateDishSafety(subject('jain'), dish({ vegType: 'nonveg', jainFriendly: true }));
    expect(meat.allowed).toBe(false);
    expect(codes(meat).reasons).toContain('JAIN_CONFLICT');
  });

  it('allows egg dishes for eggetarians but not meat or fish', () => {
    expect(evaluateDishSafety(subject('eggetarian'), dish({ vegType: 'egg' })).allowed).toBe(true);
    expect(evaluateDishSafety(subject('eggetarian'), dish({ vegType: 'veg' })).allowed).toBe(true);
    const meat = evaluateDishSafety(subject('eggetarian'), dish({ vegType: 'nonveg' }));
    expect(meat.allowed).toBe(false);
    expect(codes(meat).reasons).toContain('DIET_CONFLICT');
  });

  it('allows everything for non-veg users', () => {
    for (const vegType of ['veg', 'egg', 'nonveg']) {
      expect(evaluateDishSafety(subject('nonveg'), dish({ vegType })).allowed).toBe(true);
    }
  });
});

describe('evaluateDishSafety — availability and aggregated reasons', () => {
  it('blocks all dishes from a closed restaurant', () => {
    const res = evaluateDishSafety(subject('veg'), dish({ restaurantOpen: false }));
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toContain('RESTAURANT_CLOSED');
  });

  it('blocks unavailable dishes', () => {
    const res = evaluateDishSafety(subject('veg'), dish({ available: false }));
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toContain('DISH_UNAVAILABLE');
  });

  it('reports every blocking reason, not just the first', () => {
    const res = evaluateDishSafety(
      subject('veg', ['peanut']),
      dish({ vegType: 'nonveg', allergensRaw: '["peanut"]', available: false, restaurantOpen: false }),
    );
    expect(res.allowed).toBe(false);
    expect(codes(res).reasons).toEqual(
      expect.arrayContaining(['RESTAURANT_CLOSED', 'DISH_UNAVAILABLE', 'DIET_CONFLICT', 'ALLERGEN_CONFLICT']),
    );
    expect(res.reasons.length).toBeGreaterThanOrEqual(4);
  });

  it('describes every diet for prompts', () => {
    expect(describeDiet('veg')).toMatch(/vegetarian/i);
    expect(describeDiet('jain')).toMatch(/jain/i);
    expect(describeDiet('eggetarian')).toMatch(/egg/i);
    expect(describeDiet('nonveg')).toMatch(/non-vegetarian/i);
  });
});
