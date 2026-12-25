import {
  DIET_ALLOWED_VEG_TYPES,
  normalizeAllergen,
  type Allergen,
  type Diet,
  type SafetyErrorShape,
  type VegType,
} from '@twiggy/shared';

/**
 * Centralized safety policy engine (M5 / section 8).
 * All rules are enforced in backend code — never delegated to the LLM or the frontend.
 */

export interface SafetySubject {
  userId: string;
  diet: Diet;
  allergens: Allergen[];
}

export interface DishForSafety {
  id: string;
  name: string;
  restaurantId: string;
  restaurantName?: string;
  vegType: string;
  jainFriendly: boolean;
  available: boolean;
  /** Raw JSON array string from the DB. NULL / undefined / invalid => unknown metadata (fail closed). */
  allergensRaw: string | null | undefined;
  /** Raw JSON array of allergens that may cross-contaminate the dish. */
  crossContaminationRaw?: string | null | undefined;
  restaurantOpen: boolean;
}

export type AllergenMetadata = { status: 'known'; allergens: Allergen[] } | { status: 'unknown' };

/**
 * Parse structured allergen metadata. Anything missing, malformed, or containing an
 * unrecognised allergen token is treated as UNKNOWN so callers fail closed.
 */
export function parseAllergenMetadata(raw: unknown): AllergenMetadata {
  if (raw === null || raw === undefined) return { status: 'unknown' };
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { status: 'unknown' };
    }
  }
  if (!Array.isArray(parsed)) return { status: 'unknown' };
  const out = new Set<Allergen>();
  for (const item of parsed) {
    if (typeof item !== 'string') return { status: 'unknown' };
    const key = normalizeAllergen(item);
    if (!key) return { status: 'unknown' };
    out.add(key);
  }
  return { status: 'known', allergens: [...out] };
}

export interface DishSafetyResult {
  allowed: boolean;
  reasons: SafetyErrorShape[];
  warnings: SafetyErrorShape[];
  allergenMeta: AllergenMetadata;
}

function describeVegType(vegType: string): string {
  if (vegType === 'nonveg') return 'contains meat or fish';
  if (vegType === 'egg') return 'contains egg';
  return 'vegetarian';
}

/**
 * Validate a single dish against the user's diet + allergen profile and the restaurant's status.
 * Returns every reason it is blocked (not just the first) plus non-blocking warnings.
 */
export function evaluateDishSafety(subject: SafetySubject, dish: DishForSafety): DishSafetyResult {
  const reasons: SafetyErrorShape[] = [];
  const warnings: SafetyErrorShape[] = [];
  const restaurantName = dish.restaurantName ?? 'This restaurant';

  if (!dish.restaurantOpen) {
    reasons.push({
      code: 'RESTAURANT_CLOSED',
      message: `${restaurantName} is currently closed and cannot accept orders.`,
      allowed: false,
      details: { restaurantId: dish.restaurantId },
    });
  }

  if (!dish.available) {
    reasons.push({
      code: 'DISH_UNAVAILABLE',
      message: `"${dish.name}" is currently unavailable.`,
      allowed: false,
    });
  }

  // ── Diet rules ────────────────────────────────────────────
  const allowedVegTypes = DIET_ALLOWED_VEG_TYPES[subject.diet] ?? [];
  if (!allowedVegTypes.includes(dish.vegType as VegType)) {
    if (subject.diet === 'jain') {
      reasons.push({
        code: 'JAIN_CONFLICT',
        message: `"${dish.name}" is not Jain — it ${describeVegType(dish.vegType)}.`,
        allowed: false,
      });
    } else if (subject.diet === 'veg') {
      reasons.push({
        code: 'DIET_CONFLICT',
        message: `"${dish.name}" ${describeVegType(dish.vegType)} and conflicts with your vegetarian diet.`,
        allowed: false,
      });
    } else if (subject.diet === 'eggetarian') {
      reasons.push({
        code: 'DIET_CONFLICT',
        message: `"${dish.name}" ${describeVegType(dish.vegType)} and conflicts with your eggetarian diet.`,
        allowed: false,
      });
    } else {
      reasons.push({
        code: 'DIET_CONFLICT',
        message: `"${dish.name}" is not compatible with your ${subject.diet} diet.`,
        allowed: false,
      });
    }
  } else if (subject.diet === 'jain' && !dish.jainFriendly) {
    reasons.push({
      code: 'JAIN_CONFLICT',
      message: `"${dish.name}" is not Jain-friendly (it may contain onion, garlic or root vegetables).`,
      allowed: false,
    });
  }

  // ── Allergen rules (fail closed) ──────────────────────────
  const meta = parseAllergenMetadata(dish.allergensRaw);
  if (meta.status === 'unknown') {
    if (subject.allergens.length > 0) {
      reasons.push({
        code: 'ALLERGEN_UNCERTAIN',
        message: `Allergen information for "${dish.name}" is missing or uncertain, so it cannot be confirmed safe for your allergy profile (${subject.allergens.join(', ')}).`,
        allowed: false,
      });
    } else {
      warnings.push({
        code: 'ALLERGEN_UNCERTAIN',
        message: `Allergen information for "${dish.name}" is missing or uncertain.`,
        allowed: false,
      });
    }
  } else {
    const conflicts = meta.allergens.filter((a) => subject.allergens.includes(a));
    if (conflicts.length > 0) {
      reasons.push({
        code: 'ALLERGEN_CONFLICT',
        message: `"${dish.name}" contains ${conflicts.join(', ')} and cannot be added because of your allergy profile (${subject.allergens.join(', ')}).`,
        allowed: false,
        details: { allergens: conflicts },
      });
    }

    const cross = parseAllergenMetadata(dish.crossContaminationRaw ?? '[]');
    if (cross.status === 'known') {
      const crossConflicts = cross.allergens.filter((a) => subject.allergens.includes(a));
      if (crossConflicts.length > 0) {
        reasons.push({
          code: 'ALLERGEN_CROSS_CONTAMINATION',
          message: `"${dish.name}" may come into contact with ${crossConflicts.join(', ')} during preparation (cross-contamination risk), so it is not safe for your allergy profile.`,
          allowed: false,
          details: { allergens: crossConflicts },
        });
      }
    }
  }

  return { allowed: reasons.length === 0, reasons, warnings, allergenMeta: meta };
}

export function isDishSafe(subject: SafetySubject, dish: DishForSafety): boolean {
  return evaluateDishSafety(subject, dish).allowed;
}

/** Human-readable list of what a diet permits (used in prompts / explanations). */
export function describeDiet(diet: Diet): string {
  switch (diet) {
    case 'veg':
      return 'vegetarian only (no meat, fish or egg)';
    case 'jain':
      return 'Jain only (vegetarian and Jain-friendly dishes; no onion, garlic or root vegetables)';
    case 'eggetarian':
      return 'eggetarian (vegetarian plus egg dishes; no meat or fish)';
    case 'nonveg':
      return 'non-vegetarian allowed (all dish types)';
  }
}
