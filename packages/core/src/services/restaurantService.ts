import { prisma, type Dish, type Restaurant } from '@twiggy/database';
import { CITY_CENTERS, type Allergen } from '@twiggy/shared';
import { AppError } from '../errors';
import { combinedEtaMinutes, dishEtaMinutes, haversineKm, prepEstimateMinutes, travelMinutes } from '../geo';
import { evaluateDishSafety, parseAllergenMetadata, type SafetySubject } from '../safety/engine';
import { loadUserContext, type UserContext } from './context';

export interface RestaurantSearchFilters {
  query?: string;
  city?: string;
  cuisine?: string;
  vegOnly?: boolean;
  jainOnly?: boolean;
  maxPrice?: number;
  minRating?: number;
  maxEtaMinutes?: number;
  maxPriceBand?: number;
  openNow?: boolean;
  sortBy?: 'relevance' | 'rating' | 'eta' | 'price';
  limit?: number;
  offset?: number;
}

export interface DishView {
  id: string;
  restaurantId: string;
  name: string;
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  spiceLabel: string;
  allergens: Allergen[] | null;
  allergenInfoStatus: 'known' | 'unknown';
  crossContamination: Allergen[];
  price: number;
  prepMinutes: number;
  rating: number;
  available: boolean;
  category: string;
  etaMinutes: number;
  safe: boolean;
  blockedReasons: { code: string; message: string }[];
  warnings: { code: string; message: string }[];
}

const SPICE_LABELS = ['No spice', 'Mild', 'Medium', 'Medium-hot', 'Hot', 'Very hot'];

export function spiceLabel(level: number): string {
  return SPICE_LABELS[Math.max(0, Math.min(5, level))] ?? 'Medium';
}

export function classifyDishCategory(dishName: string, cuisine: string): string {
  if (cuisine === 'Desserts') return 'Desserts';
  if (/biryani/i.test(dishName)) return 'Biryani';
  switch (cuisine) {
    case 'Street Food':
      return 'Chaat & Street Food';
    case 'South Indian':
      return 'Dosa, Idli & Tiffin';
    case 'Chinese':
      return 'Indo-Chinese';
    case 'North Indian':
      return 'North Indian Mains';
    case 'Healthy':
      return 'Salads & Bowls';
    case 'Seafood':
      return 'Seafood Specials';
    default:
      return cuisine;
  }
}

function cityCenter(city: string): { lat: number; lng: number } {
  return CITY_CENTERS[city] ?? { lat: 12.9716, lng: 77.5946 };
}

export function viewerOrigin(ctx: UserContext): { lat: number; lng: number } {
  if (ctx.address) return { lat: ctx.address.lat, lng: ctx.address.lng };
  return cityCenter(ctx.profile.city);
}

export function toDishView(
  dish: Dish,
  restaurant: Pick<Restaurant, 'id' | 'name' | 'cuisine' | 'city' | 'isOpen' | 'lat' | 'lng'>,
  subject: SafetySubject,
  origin: { lat: number; lng: number },
): DishView {
  const distanceKm = haversineKm(origin, { lat: restaurant.lat ?? origin.lat, lng: restaurant.lng ?? origin.lng });
  return buildDishView(dish, restaurant, subject, origin, distanceKm);
}

function buildDishView(
  dish: Dish,
  restaurant: Pick<Restaurant, 'id' | 'name' | 'cuisine' | 'city' | 'isOpen' | 'lat' | 'lng'>,
  subject: SafetySubject,
  origin: { lat: number; lng: number },
  distanceKm?: number,
): DishView {
  const dist = distanceKm ?? haversineKm(origin, { lat: restaurant.lat, lng: restaurant.lng });
  const safety = evaluateDishSafety(subject, {
    id: dish.id,
    name: dish.name,
    restaurantId: restaurant.id,
    restaurantName: restaurant.name,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    available: dish.available,
    allergensRaw: dish.allergens,
    crossContaminationRaw: dish.crossContamination,
    restaurantOpen: restaurant.isOpen,
  });
  const meta = safety.allergenMeta;
  const cross = parseAllergenMetadata(dish.crossContamination ?? '[]');
  return {
    id: dish.id,
    restaurantId: dish.restaurantId,
    name: dish.name,
    vegType: dish.vegType,
    jainFriendly: dish.jainFriendly,
    spiceLevel: dish.spiceLevel,
    spiceLabel: spiceLabel(dish.spiceLevel),
    allergens: meta.status === 'known' ? meta.allergens : null,
    allergenInfoStatus: meta.status,
    crossContamination: cross.status === 'known' ? cross.allergens : [],
    price: Number(dish.price),
    prepMinutes: dish.prepMinutes,
    rating: dish.rating,
    available: dish.available,
    category: classifyDishCategory(dish.name, restaurant.cuisine),
    etaMinutes: dishEtaMinutes(dish.prepMinutes, dist),
    safe: safety.allowed,
    blockedReasons: safety.reasons.map((r) => ({ code: r.code, message: r.message })),
    warnings: safety.warnings.map((r) => ({ code: r.code, message: r.message })),
  };
}

interface LoadedRestaurant extends Restaurant {
  dishes: Dish[];
}

function computeRestaurantMetrics(r: LoadedRestaurant, origin: { lat: number; lng: number }) {
  const distanceKm = haversineKm(origin, { lat: r.lat, lng: r.lng });
  const availableDishes = r.dishes.filter((d) => d.available);
  const etaMinutes = combinedEtaMinutes(
    availableDishes.map((d) => d.prepMinutes),
    distanceKm,
  );
  const prices = availableDishes.map((d) => Number(d.price));
  return {
    distanceKm,
    etaMinutes,
    travelMinutes: travelMinutes(distanceKm),
    prepEstimateMinutes: prepEstimateMinutes(availableDishes.map((d) => d.prepMinutes)),
    minPrice: prices.length ? Math.min(...prices) : 0,
    maxPrice: prices.length ? Math.max(...prices) : 0,
    vegFriendly: r.dishes.some((d) => d.vegType === 'veg'),
    hasJainOptions: r.dishes.some((d) => d.jainFriendly && d.vegType === 'veg'),
  };
}

function summarizeRestaurant(r: LoadedRestaurant, origin: { lat: number; lng: number }) {
  const m = computeRestaurantMetrics(r, origin);
  return {
    id: r.id,
    name: r.name,
    city: r.city,
    cuisine: r.cuisine,
    description: r.description,
    rating: r.rating,
    isOpen: r.isOpen,
    openHours: r.openHours,
    priceBand: r.priceBand,
    lat: r.lat,
    lng: r.lng,
    distanceKm: m.distanceKm,
    etaMinutes: m.etaMinutes,
    travelMinutes: m.travelMinutes,
    prepEstimateMinutes: m.prepEstimateMinutes,
    priceRange: { min: m.minPrice, max: m.maxPrice },
    vegFriendly: m.vegFriendly,
    hasJainOptions: m.hasJainOptions,
    dishCount: r.dishes.length,
  };
}

/** Search restaurants for the given authenticated user (profile-aware ETA, city default, open filter). */
export async function searchRestaurants(userId: string, filters: RestaurantSearchFilters) {
  const ctx = await loadUserContext(userId);
  return searchRestaurantsForContext(ctx, filters);
}

export async function searchRestaurantsForContext(ctx: UserContext, filters: RestaurantSearchFilters) {
  const origin = viewerOrigin(ctx);
  const defaultCity = ctx.address?.city ?? ctx.profile.city;
  const cityFilterRaw = filters.city?.trim();
  const apiReadsAnyCity = cityFilterRaw === '*' || cityFilterRaw?.toLowerCase() === 'all';
  const cityFilter = apiReadsAnyCity ? undefined : (cityFilterRaw && cityFilterRaw.length > 0 ? cityFilterRaw : defaultCity);
  const query = filters.query?.trim();

  const where: Record<string, unknown> = {};
  if (cityFilter) {
    const canonicalCity = Object.keys(CITY_CENTERS).find((c) => c.toLowerCase() === cityFilter.toLowerCase());
    where.city = canonicalCity ?? cityFilter;
  }
  if (filters.cuisine) {
    where.cuisine = { equals: filters.cuisine.trim() };
  }
  if (filters.minRating !== undefined) where.rating = { gte: filters.minRating };
  if (filters.openNow) where.isOpen = true;
  if (filters.maxPriceBand !== undefined) where.priceBand = { lte: filters.maxPriceBand };

  const restaurants = (await prisma.restaurant.findMany({
    where,
    include: { dishes: true },
    orderBy: { id: 'asc' },
  })) as LoadedRestaurant[];

  const lowerQuery = query?.toLowerCase();
  const limit = Math.min(Math.max(filters.limit ?? 20, 1), 50);
  const offset = Math.max(filters.offset ?? 0, 0);

  const scored = [];
  for (const r of restaurants) {
    const metrics = computeRestaurantMetrics(r, origin);
    const availableDishes = r.dishes.filter((d) => d.available);
    const nameMatch = lowerQuery ? r.name.toLowerCase().includes(lowerQuery) : false;
    const cuisineMatch = lowerQuery ? r.cuisine.toLowerCase().includes(lowerQuery) : false;
    const matchedDishes = lowerQuery
      ? availableDishes.filter((d) => d.name.toLowerCase().includes(lowerQuery))
      : [];
    const priceMatchedDishes =
      filters.maxPrice !== undefined
        ? availableDishes.filter((d) => Number(d.price) <= filters.maxPrice!)
        : [];

    if (lowerQuery && !nameMatch && !cuisineMatch && matchedDishes.length === 0) continue;
    if (filters.vegOnly && !metrics.vegFriendly) continue;
    if (filters.jainOnly && !metrics.hasJainOptions) continue;
    if (filters.maxPrice !== undefined && priceMatchedDishes.length === 0) continue;
    if (filters.maxEtaMinutes !== undefined && metrics.etaMinutes > filters.maxEtaMinutes) continue;

    scored.push({
      r,
      metrics,
      nameMatch,
      matchedDishes,
      summary: summarizeRestaurant(r, origin),
    });
  }

  const sortBy = filters.sortBy ?? (query ? 'relevance' : 'rating');
  scored.sort((a, b) => {
    if (sortBy === 'rating') return b.r.rating - a.r.rating || a.metrics.etaMinutes - b.metrics.etaMinutes;
    if (sortBy === 'eta') return a.metrics.etaMinutes - b.metrics.etaMinutes || b.r.rating - a.r.rating;
    if (sortBy === 'price') return a.metrics.minPrice - b.metrics.minPrice || b.r.rating - a.r.rating;
    // relevance
    const aScore = (a.nameMatch ? 2 : 0) + (a.matchedDishes.length > 0 ? 1 : 0);
    const bScore = (b.nameMatch ? 2 : 0) + (b.matchedDishes.length > 0 ? 1 : 0);
    return bScore - aScore || b.r.rating - a.r.rating;
  });

  const total = scored.length;
  const page = scored.slice(offset, offset + limit);
  const items = page.map(({ r, summary, matchedDishes }) => ({
    ...summary,
    matchedDishes: matchedDishes.slice(0, 8).map((d) => ({
      id: d.id,
      name: d.name,
      price: Number(d.price),
      vegType: d.vegType,
      spiceLevel: d.spiceLevel,
      prepMinutes: d.prepMinutes,
      etaMinutes: dishEtaMinutes(d.prepMinutes, summary.distanceKm),
      safe: evaluateDishSafety(ctx.subject, {
        id: d.id,
        name: d.name,
        restaurantId: r.id,
        restaurantName: r.name,
        vegType: d.vegType,
        jainFriendly: d.jainFriendly,
        available: d.available,
        allergensRaw: d.allergens,
        crossContaminationRaw: d.crossContamination,
        restaurantOpen: r.isOpen,
      }).allowed,
    })),
    topDishes: [...r.dishes]
      .filter((d) => d.available)
      .sort((a, b) => b.rating - a.rating)
      .slice(0, 3)
      .map((d) => ({
        id: d.id,
        name: d.name,
        price: Number(d.price),
        vegType: d.vegType,
        spiceLevel: d.spiceLevel,
        rating: d.rating,
        jainFriendly: d.jainFriendly,
      })),
  }));

  return {
    total,
    limit,
    offset,
    city: cityFilter ?? null,
    filters: {
      query: query ?? null,
      cuisine: filters.cuisine ?? null,
      vegOnly: Boolean(filters.vegOnly),
      jainOnly: Boolean(filters.jainOnly),
      maxPrice: filters.maxPrice ?? null,
      minRating: filters.minRating ?? null,
      maxEtaMinutes: filters.maxEtaMinutes ?? null,
      openNow: Boolean(filters.openNow),
      sortBy,
    },
    etaFormula: 'eta = prepMinutes + max(4, ceil(distanceKm / 20 km/h * 60)) + 3',
    items,
  };
}

export async function getRestaurant(userId: string, restaurantId: string) {
  const ctx = await loadUserContext(userId);
  const restaurant = (await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: { dishes: { orderBy: { id: 'asc' } } },
  })) as LoadedRestaurant | null;
  if (!restaurant) throw new AppError('NOT_FOUND', `Restaurant "${restaurantId}" was not found.`, 404);

  const origin = viewerOrigin(ctx);
  const summary = summarizeRestaurant(restaurant, origin);
  const dishes = restaurant.dishes.map((d) => toDishView(d, restaurant, ctx.subject, origin));
  return { ...summary, dishes };
}

export interface MenuOptions {
  query?: string;
  safeOnly?: boolean;
}

export async function getMenu(userId: string, restaurantId: string, opts: MenuOptions = {}) {
  const ctx = await loadUserContext(userId);
  return getMenuForContext(ctx, restaurantId, opts);
}

export async function getMenuForContext(ctx: UserContext, restaurantId: string, opts: MenuOptions = {}) {
  const restaurant = (await prisma.restaurant.findUnique({
    where: { id: restaurantId },
    include: { dishes: { orderBy: { id: 'asc' } } },
  })) as LoadedRestaurant | null;
  if (!restaurant) throw new AppError('NOT_FOUND', `Restaurant "${restaurantId}" was not found.`, 404);

  const origin = viewerOrigin(ctx);
  const summary = summarizeRestaurant(restaurant, origin);
  let dishes = restaurant.dishes.map((d) => toDishView(d, restaurant, ctx.subject, origin));

  if (opts.query) {
    const q = opts.query.toLowerCase();
    dishes = dishes.filter((d) => d.name.toLowerCase().includes(q) || d.category.toLowerCase().includes(q));
  }
  const safeCount = dishes.filter((d) => d.safe && d.available).length;
  if (opts.safeOnly) dishes = dishes.filter((d) => d.safe);

  const categories = [...new Set(dishes.map((d) => d.category))];
  return {
    restaurant: { ...summary, isOpen: restaurant.isOpen },
    userConstraints: {
      diet: ctx.profile.diet,
      allergens: ctx.profile.allergens,
      note: 'safe=true means the dish passed the backend diet + allergen + availability policy for this user.',
    },
    safeDishCount: safeCount,
    dishCount: dishes.length,
    categories,
    dishes,
  };
}

export async function getDish(userId: string, dishId: string) {
  const ctx = await loadUserContext(userId);
  const dish = await prisma.dish.findUnique({ where: { id: dishId }, include: { restaurant: true } });
  if (!dish) throw new AppError('NOT_FOUND', `Dish "${dishId}" was not found.`, 404);
  const origin = viewerOrigin(ctx);
  const view = toDishView(dish, dish.restaurant, ctx.subject, origin);
  return {
    ...view,
    restaurant: summarizeRestaurant({ ...dish.restaurant, dishes: [] } as LoadedRestaurant, origin),
  };
}

export interface DishSearchFilters {
  query?: string;
  city?: string;
  category?: string;
  vegOnly?: boolean;
  safeOnly?: boolean;
  maxPrice?: number;
  spicy?: boolean;
  limit?: number;
  sortBy?: 'rating' | 'price' | 'eta';
}

/** Search dishes by name across restaurants in the user's city (used for featured dishes & dish search). */
export async function searchDishes(userId: string, filters: DishSearchFilters) {
  const ctx = await loadUserContext(userId);
  const origin = viewerOrigin(ctx);
  const defaultCity = ctx.address?.city ?? ctx.profile.city;
  const cityFilterRaw = filters.city?.trim();
  const anyCity = cityFilterRaw === '*' || cityFilterRaw?.toLowerCase() === 'all';
  const cityFilter = anyCity ? undefined : cityFilterRaw && cityFilterRaw.length > 0 ? cityFilterRaw : defaultCity;
  const canonicalCity = cityFilter
    ? (Object.keys(CITY_CENTERS).find((c) => c.toLowerCase() === cityFilter.toLowerCase()) ?? cityFilter)
    : undefined;

  const restaurants = (await prisma.restaurant.findMany({
    where: { ...(canonicalCity ? { city: canonicalCity } : {}), isOpen: true },
    include: { dishes: true },
  })) as LoadedRestaurant[];
  const rMap = new Map(restaurants.map((r) => [r.id, r]));

  const q = filters.query?.trim().toLowerCase();
  const results = [];
  for (const r of restaurants) {
    const distanceKm = haversineKm(origin, { lat: r.lat, lng: r.lng });
    for (const d of r.dishes) {
      if (!d.available) continue;
      if (q && !d.name.toLowerCase().includes(q)) continue;
      if (filters.vegOnly && d.vegType !== 'veg') continue;
      if (filters.maxPrice !== undefined && Number(d.price) > filters.maxPrice) continue;
      if (filters.spicy && d.spiceLevel < 3) continue;
      const category = classifyDishCategory(d.name, r.cuisine);
      if (filters.category && category.toLowerCase() !== filters.category.toLowerCase()) continue;
      const view = buildDishView(d, r, ctx.subject, origin, distanceKm);
      if (filters.safeOnly && !view.safe) continue;
      results.push({
        ...view,
        etaMinutes: dishEtaMinutes(d.prepMinutes, distanceKm),
        restaurant: {
          id: r.id,
          name: r.name,
          cuisine: r.cuisine,
          city: r.city,
          rating: r.rating,
          isOpen: r.isOpen,
          distanceKm,
          etaMinutes: combinedEtaMinutes(r.dishes.filter((x) => x.available).map((x) => x.prepMinutes), distanceKm),
        },
      });
    }
  }

  const sortBy = filters.sortBy ?? 'rating';
  results.sort((a, b) => {
    if (sortBy === 'price') return a.price - b.price || b.rating - a.rating;
    if (sortBy === 'eta') return a.etaMinutes - b.etaMinutes || b.rating - a.rating;
    return b.rating - a.rating || a.price - b.price;
  });

  const limit = Math.min(Math.max(filters.limit ?? 24, 1), 100);
  return { total: results.length, count: Math.min(limit, results.length), items: results.slice(0, limit) };
}
