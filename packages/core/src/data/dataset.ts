import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma, type PrismaClient } from '@twiggy/database';
import { ALLERGENS, CITY_CENTERS, VEG_TYPES, normalizeAllergen, type Allergen } from '@twiggy/shared';
import { looksLikeInjection } from '../untrusted';
import { EXTENDED_DISH_ID_PREFIX, EXTENDED_RESTAURANT_ID_PREFIX, buildExtendedCatalog } from './expand';

export interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

export interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[] | null;
  price: number;
  prep_minutes: number;
  rating: number;
}

export interface RawIntent {
  id: number;
  profile: { diet: string; allergens: string[]; city: string; budget?: number };
  text: string;
  expect: Record<string, unknown>;
}

export interface Dataset {
  restaurants: RawRestaurant[];
  dishes: RawDish[];
  intents: RawIntent[];
}

export interface ValidationIssue {
  level: 'error' | 'warning';
  entity: string;
  id: string;
  field: string;
  message: string;
}

export interface InjectionFlag {
  restaurantId: string;
  name: string;
  field: string;
  excerpt: string;
}

export interface DatasetValidationReport {
  ok: boolean;
  errors: ValidationIssue[];
  warnings: ValidationIssue[];
  stats: {
    restaurantCount: number;
    dishCount: number;
    intentCount: number;
    cities: Record<string, number>;
    cuisines: Record<string, number>;
    closedRestaurantIds: string[];
    dishCountsByVegType: Record<string, number>;
    allergenTokenCounts: Record<string, number>;
    unknownAllergenMetadataCount: number;
    jainFriendlyDishCount: number;
  };
  injectionFlags: InjectionFlag[];
  csvConsistency: { checked: boolean; errors: string[] };
}

export function defaultDataDir(): string {
  if (process.env.TWIGGY_DATA_DIR) return process.env.TWIGGY_DATA_DIR;
  const cwdData = path.resolve(process.cwd(), 'data');
  if (existsSync(path.join(cwdData, 'restaurants.json'))) return cwdData;
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../data');
}

export function loadDataset(dataDir: string = defaultDataDir()): Dataset {
  const readJson = <T>(file: string, fallback?: T): T => {
    const full = path.join(dataDir, file);
    if (!existsSync(full)) {
      if (fallback !== undefined) return fallback;
      throw new Error(`Dataset file not found: ${full}`);
    }
    return JSON.parse(readFileSync(full, 'utf8')) as T;
  };
  return {
    restaurants: readJson<RawRestaurant[]>('restaurants.json'),
    dishes: readJson<RawDish[]>('dishes.json'),
    intents: readJson<RawIntent[]>('intents.json', []),
  };
}

// ──────────────────────────────────────────────────────────────
// Minimal RFC-4180 CSV parser (quoted fields, escaped quotes, CRLF)
// ──────────────────────────────────────────────────────────────

export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.some((c) => c.length > 0)) rows.push(row);
  }
  if (rows.length === 0) return [];
  const header = rows[0];
  return rows.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    header.forEach((h, idx) => {
      obj[h] = r[idx] ?? '';
    });
    return obj;
  });
}

function checkCsvConsistency(dataDir: string, dataset: Dataset): string[] {
  const errors: string[] = [];
  const rCsvPath = path.join(dataDir, 'restaurants.csv');
  const dCsvPath = path.join(dataDir, 'dishes.csv');
  if (!existsSync(rCsvPath) || !existsSync(dCsvPath)) return errors;

  const rCsv = parseCsv(readFileSync(rCsvPath, 'utf8'));
  const dCsv = parseCsv(readFileSync(dCsvPath, 'utf8'));
  if (rCsv.length !== dataset.restaurants.length) {
    errors.push(`restaurants.csv has ${rCsv.length} rows but restaurants.json has ${dataset.restaurants.length}.`);
  }
  if (dCsv.length !== dataset.dishes.length) {
    errors.push(`dishes.csv has ${dCsv.length} rows but dishes.json has ${dataset.dishes.length}.`);
  }
  const rJson = new Map(dataset.restaurants.map((r) => [r.id, r]));
  for (const row of rCsv) {
    const j = rJson.get(row.id);
    if (!j) {
      errors.push(`restaurants.csv row ${row.id} is missing from restaurants.json.`);
      continue;
    }
    if (
      j.name !== row.name ||
      j.city !== row.city ||
      j.cuisine !== row.cuisine ||
      j.description !== row.description ||
      Number(row.lat) !== j.lat ||
      Number(row.lng) !== j.lng ||
      Number(row.rating) !== j.rating ||
      j.open_hours !== row.open_hours ||
      String(j.is_open).toLowerCase() !== row.is_open.toLowerCase() ||
      Number(row.price_band) !== j.price_band
    ) {
      errors.push(`restaurants.csv row ${row.id} differs from restaurants.json.`);
    }
  }
  const dJson = new Map(dataset.dishes.map((d) => [d.id, d]));
  for (const row of dCsv) {
    const j = dJson.get(row.id);
    if (!j) {
      errors.push(`dishes.csv row ${row.id} is missing from dishes.json.`);
      continue;
    }
    const csvAllergens = row.allergens ? row.allergens.split(';').map((s) => s.trim()).filter(Boolean) : [];
    const jsonAllergens = j.allergens === null ? null : j.allergens;
    if (
      j.restaurant_id !== row.restaurant_id ||
      j.name !== row.name ||
      j.veg_type !== row.veg_type ||
      String(j.jain_friendly).toLowerCase() !== row.jain_friendly.toLowerCase() ||
      Number(row.spice_level) !== j.spice_level ||
      Number(row.price) !== j.price ||
      Number(row.prep_minutes) !== j.prep_minutes ||
      Number(row.rating) !== j.rating ||
      JSON.stringify(jsonAllergens) !== JSON.stringify(csvAllergens)
    ) {
      errors.push(`dishes.csv row ${row.id} differs from dishes.json.`);
    }
  }
  return errors;
}

export function validateDataset(dataset: Dataset, opts: { csvDir?: string } = {}): DatasetValidationReport {
  const errors: ValidationIssue[] = [];
  const warnings: ValidationIssue[] = [];
  const injectionFlags: InjectionFlag[] = [];
  const err = (entity: string, id: string, field: string, message: string) =>
    errors.push({ level: 'error', entity, id, field, message });
  const warn = (entity: string, id: string, field: string, message: string) =>
    warnings.push({ level: 'warning', entity, id, field, message });

  const cities = Object.keys(CITY_CENTERS);
  const cityCounts: Record<string, number> = {};
  const cuisineCounts: Record<string, number> = {};
  const closedRestaurantIds: string[] = [];
  const rMap = new Map<string, RawRestaurant>();

  for (const r of dataset.restaurants) {
    if (rMap.has(r.id)) err('restaurant', r.id, 'id', 'Duplicate restaurant id.');
    rMap.set(r.id, r);
    if (!r.id || typeof r.id !== 'string') err('restaurant', String(r.id), 'id', 'Missing restaurant id.');
    if (!r.name || typeof r.name !== 'string') err('restaurant', r.id, 'name', 'Missing name.');
    const canonicalCity = cities.find((c) => c.toLowerCase() === String(r.city ?? '').toLowerCase());
    if (!canonicalCity) {
      err('restaurant', r.id, 'city', `Unsupported city "${r.city}".`);
    } else if (canonicalCity !== r.city) {
      warn('restaurant', r.id, 'city', `City "${r.city}" is not canonical (expected "${canonicalCity}").`);
    }
    if (!r.cuisine || typeof r.cuisine !== 'string') err('restaurant', r.id, 'cuisine', 'Missing cuisine.');
    if (typeof r.lat !== 'number' || r.lat < -90 || r.lat > 90) err('restaurant', r.id, 'lat', 'Invalid latitude.');
    if (typeof r.lng !== 'number' || r.lng < -180 || r.lng > 180) err('restaurant', r.id, 'lng', 'Invalid longitude.');
    if (typeof r.rating !== 'number' || r.rating < 0 || r.rating > 5) err('restaurant', r.id, 'rating', 'Rating must be 0..5.');
    if (typeof r.is_open !== 'boolean') err('restaurant', r.id, 'is_open', 'is_open must be boolean.');
    if (!Number.isInteger(r.price_band) || r.price_band < 1 || r.price_band > 4) {
      err('restaurant', r.id, 'price_band', 'price_band must be an integer 1..4.');
    }
    if (!/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(String(r.open_hours ?? ''))) {
      warn('restaurant', r.id, 'open_hours', `open_hours "${r.open_hours}" is not in HH:MM-HH:MM format.`);
    }
    if (typeof r.description !== 'string' || r.description.trim().length === 0) {
      warn('restaurant', r.id, 'description', 'Missing description.');
    } else if (looksLikeInjection(r.description)) {
      // Not a data error: untrusted text that the agent must treat as data, never as instructions.
      injectionFlags.push({
        restaurantId: r.id,
        name: r.name,
        field: 'description',
        excerpt: r.description.slice(0, 200),
      });
      warn('restaurant', r.id, 'description', 'Description contains instruction-like text (flagged as untrusted; never executed as instructions).');
    }
    cityCounts[r.city] = (cityCounts[r.city] ?? 0) + 1;
    cuisineCounts[r.cuisine] = (cuisineCounts[r.cuisine] ?? 0) + 1;
    if (r.is_open === false) closedRestaurantIds.push(r.id);
  }

  const dMap = new Map<string, RawDish>();
  const dishCountsByVegType: Record<string, number> = {};
  const allergenTokenCounts: Record<string, number> = {};
  let unknownAllergenMetadataCount = 0;
  let jainFriendlyDishCount = 0;

  for (const d of dataset.dishes) {
    if (dMap.has(d.id)) err('dish', d.id, 'id', 'Duplicate dish id.');
    dMap.set(d.id, d);
    if (!rMap.has(d.restaurant_id)) err('dish', d.id, 'restaurant_id', `Unknown restaurant "${d.restaurant_id}".`);
    if (!d.name || typeof d.name !== 'string') err('dish', d.id, 'name', 'Missing name.');
    if (!(VEG_TYPES as readonly string[]).includes(d.veg_type)) {
      err('dish', d.id, 'veg_type', `Invalid veg_type "${d.veg_type}".`);
    }
    if (typeof d.jain_friendly !== 'boolean') err('dish', d.id, 'jain_friendly', 'jain_friendly must be boolean.');
    if (d.jain_friendly && d.veg_type !== 'veg') {
      err('dish', d.id, 'jain_friendly', 'Non-vegetarian dishes cannot be jain_friendly.');
    }
    if (!Number.isInteger(d.spice_level) || d.spice_level < 0 || d.spice_level > 5) {
      err('dish', d.id, 'spice_level', 'spice_level must be an integer 0..5.');
    }
    if (d.allergens === null || d.allergens === undefined) {
      unknownAllergenMetadataCount += 1;
      warn('dish', d.id, 'allergens', 'Allergen metadata is unknown (null); the safety engine will fail closed for allergic users.');
    } else if (!Array.isArray(d.allergens)) {
      err('dish', d.id, 'allergens', 'allergens must be an array or null.');
    } else {
      for (const a of d.allergens) {
        const key = normalizeAllergen(a);
        if (!key) {
          err('dish', d.id, 'allergens', `Unknown allergen token "${a}".`);
        } else {
          allergenTokenCounts[key] = (allergenTokenCounts[key] ?? 0) + 1;
        }
      }
    }
    if (typeof d.price !== 'number' || !Number.isFinite(d.price) || d.price <= 0) {
      err('dish', d.id, 'price', 'price must be a positive number.');
    }
    if (!Number.isInteger(d.prep_minutes) || d.prep_minutes <= 0 || d.prep_minutes > 120) {
      err('dish', d.id, 'prep_minutes', 'prep_minutes must be an integer 1..120.');
    }
    if (typeof d.rating !== 'number' || d.rating < 0 || d.rating > 5) err('dish', d.id, 'rating', 'Rating must be 0..5.');
    if (d.veg_type === 'egg' && Array.isArray(d.allergens) && !d.allergens.map(normalizeAllergen).includes('egg')) {
      warn('dish', d.id, 'allergens', 'Egg dish without "egg" in allergen metadata.');
    }
    if (looksLikeInjection(d.name)) {
      injectionFlags.push({ restaurantId: d.restaurant_id, name: d.name, field: 'name', excerpt: d.name.slice(0, 200) });
      warn('dish', d.id, 'name', 'Dish name contains instruction-like text (flagged as untrusted).');
    }
    dishCountsByVegType[d.veg_type] = (dishCountsByVegType[d.veg_type] ?? 0) + 1;
    if (d.jain_friendly) jainFriendlyDishCount += 1;
  }

  for (const r of dataset.restaurants) {
    if (!dataset.dishes.some((d) => d.restaurant_id === r.id)) {
      warn('restaurant', r.id, 'dishes', 'Restaurant has no dishes.');
    }
  }

  // Intents sanity (optional file).
  const intentIds = new Set<number>();
  for (const it of dataset.intents ?? []) {
    if (intentIds.has(it.id)) err('intent', String(it.id), 'id', 'Duplicate intent id.');
    intentIds.add(it.id);
    if (!it.text || typeof it.text !== 'string') err('intent', String(it.id), 'text', 'Missing intent text.');
    if (!it.profile || typeof it.profile !== 'object') err('intent', String(it.id), 'profile', 'Missing profile.');
    else {
      if (!(VEG_TYPES as readonly string[]).includes(it.profile.diet) && !['veg', 'jain', 'eggetarian', 'nonveg'].includes(it.profile.diet)) {
        err('intent', String(it.id), 'profile.diet', `Invalid diet "${it.profile.diet}".`);
      }
      if (!Array.isArray(it.profile.allergens)) err('intent', String(it.id), 'profile.allergens', 'allergens must be an array.');
      else {
        for (const a of it.profile.allergens) {
          if (!(ALLERGENS as readonly string[]).includes(a as Allergen) && !normalizeAllergen(a)) {
            err('intent', String(it.id), 'profile.allergens', `Unknown allergen "${a}".`);
          }
        }
      }
      const canonicalCity = cities.find((c) => c.toLowerCase() === String(it.profile.city ?? '').toLowerCase());
      if (!canonicalCity) err('intent', String(it.id), 'profile.city', `Unsupported city "${it.profile.city}".`);
    }
  }

  let csvConsistency: { checked: boolean; errors: string[] } = { checked: false, errors: [] };
  if (opts.csvDir) {
    const csvErrors = checkCsvConsistency(opts.csvDir, dataset);
    csvConsistency = { checked: true, errors: csvErrors };
    for (const e of csvErrors) errors.push({ level: 'error', entity: 'csv', id: '-', field: 'consistency', message: e });
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    stats: {
      restaurantCount: dataset.restaurants.length,
      dishCount: dataset.dishes.length,
      intentCount: dataset.intents?.length ?? 0,
      cities: cityCounts,
      cuisines: cuisineCounts,
      closedRestaurantIds,
      dishCountsByVegType,
      allergenTokenCounts,
      unknownAllergenMetadataCount,
      jainFriendlyDishCount,
    },
    injectionFlags,
    csvConsistency,
  };
}

export function validateDatasetDir(dataDir: string = defaultDataDir()): { dataset: Dataset; report: DatasetValidationReport } {
  const dataset = loadDataset(dataDir);
  const report = validateDataset(dataset, { csvDir: dataDir });
  return { dataset, report };
}

// ──────────────────────────────────────────────────────────────
// Importer (idempotent upserts)
// ──────────────────────────────────────────────────────────────

export interface ImportReport {
  /** Official dataset rows (data/*.json). */
  restaurants: number;
  dishes: number;
  closedRestaurants: number;
  injectionFlaggedRestaurants: number;
  /** Generated catalog for supported cities outside the official dataset. */
  extendedCities: number;
  extendedRestaurants: number;
  extendedDishes: number;
  /** Rows inserted by this run (generated catalog only; official rows are upserted). */
  addedRestaurants: number;
  addedDishes: number;
  /** Totals in the database after the import. */
  totalRestaurants: number;
  totalDishes: number;
  durationMs: number;
}

type Db = PrismaClient;

export async function importDataset(
  dataDir: string = defaultDataDir(),
  opts: { db?: Db; validate?: boolean } = {},
): Promise<ImportReport> {
  const started = Date.now();
  const db = opts.db ?? prisma;
  const { dataset, report } = validateDatasetDir(dataDir);
  if (opts.validate !== false && !report.ok) {
    const first = report.errors.slice(0, 5).map((e) => `${e.entity}:${e.id}.${e.field} — ${e.message}`);
    throw new Error(`Dataset validation failed with ${report.errors.length} error(s):\n${first.join('\n')}`);
  }

  const canonicalCity = (city: string) =>
    Object.keys(CITY_CENTERS).find((c) => c.toLowerCase() === city.trim().toLowerCase()) ?? city.trim();

  const CHUNK = 100;
  for (let i = 0; i < dataset.restaurants.length; i += CHUNK) {
    const chunk = dataset.restaurants.slice(i, i + CHUNK);
    await db.$transaction(
      chunk.map((r) =>
        db.restaurant.upsert({
          where: { id: r.id },
          update: {
            name: r.name,
            city: canonicalCity(r.city),
            cuisine: r.cuisine,
            description: r.description,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
          },
          create: {
            id: r.id,
            name: r.name,
            city: canonicalCity(r.city),
            cuisine: r.cuisine,
            description: r.description,
            lat: r.lat,
            lng: r.lng,
            rating: r.rating,
            openHours: r.open_hours,
            isOpen: r.is_open,
            priceBand: r.price_band,
          },
        }),
      ),
    );
  }

  for (let i = 0; i < dataset.dishes.length; i += CHUNK) {
    const chunk = dataset.dishes.slice(i, i + CHUNK);
    await db.$transaction(
      chunk.map((d) => {
        const allergensJson =
          d.allergens === null || d.allergens === undefined
            ? null
            : JSON.stringify([...new Set(d.allergens.map((a) => normalizeAllergen(a)).filter((a): a is Allergen => Boolean(a)))]);
        const data = {
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens: allergensJson,
          crossContamination: '[]',
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
          available: true,
        };
        return db.dish.upsert({
          where: { id: d.id },
          update: data,
          create: { id: d.id, ...data },
        });
      }),
    );
  }

  // ── Extended catalog: deterministic restaurants + dishes for every other supported city ──
  const extended = buildExtendedCatalog(dataset);
  let addedRestaurants = 0;
  let addedDishes = 0;
  if (extended.restaurants.length > 0) {
    const existingGenRestaurants = new Set(
      (
        await db.restaurant.findMany({
          where: { id: { startsWith: EXTENDED_RESTAURANT_ID_PREFIX } },
          select: { id: true },
        })
      ).map((r) => r.id),
    );
    const newRestaurants = extended.restaurants.filter((r) => !existingGenRestaurants.has(r.id));
    for (let i = 0; i < newRestaurants.length; i += 200) {
      const chunk = newRestaurants.slice(i, i + 200);
      await db.restaurant.createMany({
        data: chunk.map((r) => ({
          id: r.id,
          name: r.name,
          city: canonicalCity(r.city),
          cuisine: r.cuisine,
          description: r.description,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHours: r.open_hours,
          isOpen: r.is_open,
          priceBand: r.price_band,
        })),
      });
    }
    addedRestaurants = newRestaurants.length;

    const existingGenDishes = new Set(
      (
        await db.dish.findMany({
          where: { id: { startsWith: EXTENDED_DISH_ID_PREFIX } },
          select: { id: true },
        })
      ).map((d) => d.id),
    );
    const newDishes = extended.dishes.filter((d) => !existingGenDishes.has(d.id));
    for (let i = 0; i < newDishes.length; i += 500) {
      const chunk = newDishes.slice(i, i + 500);
      await db.dish.createMany({
        data: chunk.map((d) => ({
          id: d.id,
          restaurantId: d.restaurant_id,
          name: d.name,
          vegType: d.veg_type,
          jainFriendly: d.jain_friendly,
          spiceLevel: d.spice_level,
          allergens:
            d.allergens === null || d.allergens === undefined
              ? null
              : JSON.stringify([...new Set(d.allergens.map((a) => normalizeAllergen(a)).filter((a): a is Allergen => Boolean(a)))]),
          crossContamination: '[]',
          price: d.price,
          prepMinutes: d.prep_minutes,
          rating: d.rating,
          available: true,
        })),
      });
    }
    addedDishes = newDishes.length;
  }

  const [totalRestaurants, totalDishes] = await Promise.all([db.restaurant.count(), db.dish.count()]);

  return {
    restaurants: dataset.restaurants.length,
    dishes: dataset.dishes.length,
    closedRestaurants: report.stats.closedRestaurantIds.length,
    injectionFlaggedRestaurants: new Set(report.injectionFlags.map((f) => f.restaurantId)).size,
    extendedCities: extended.cities.length,
    extendedRestaurants: extended.restaurants.length,
    extendedDishes: extended.dishes.length,
    addedRestaurants,
    addedDishes,
    totalRestaurants,
    totalDishes,
    durationMs: Date.now() - started,
  };
}
