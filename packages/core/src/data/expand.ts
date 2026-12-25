import { CITY_CENTERS } from '@twiggy/shared';
import { looksLikeInjection } from '../untrusted';
import type { Dataset, RawDish, RawRestaurant } from './dataset';

export const EXTENDED_RESTAURANT_ID_PREFIX = 'G';
export const EXTENDED_DISH_ID_PREFIX = 'GD';

/** Brand name used for the generated restaurant of each cuisine in every extended city. */
export const EXTENDED_CUISINE_BRANDS: Record<string, string> = {
  'South Indian': 'Madras Tiffin House',
  Chinese: 'Dragon Wok',
  Biryani: 'Nawab Biryani House',
  'Street Food': 'Chaat Gali',
  Healthy: 'Green Bowl Kitchen',
  Desserts: 'Mithai & More',
  'North Indian': 'Tandoor Junction',
  Seafood: 'Coastal Catch',
};

export interface ExtendedCityCatalog {
  city: string;
  restaurants: RawRestaurant[];
  dishes: RawDish[];
}

export interface ExtendedCatalog {
  cities: ExtendedCityCatalog[];
  restaurants: RawRestaurant[];
  dishes: RawDish[];
  templates: { cuisine: string; restaurantId: string; restaurantName: string }[];
}

function round5(n: number): number {
  return Math.round(n * 1e5) / 1e5;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

/** One clean, open template restaurant per cuisine from the official dataset. */
export function pickCuisineTemplates(dataset: Dataset): Map<string, { restaurant: RawRestaurant; dishes: RawDish[] }> {
  const dishesByRestaurant = new Map<string, RawDish[]>();
  for (const d of dataset.dishes) {
    const list = dishesByRestaurant.get(d.restaurant_id);
    if (list) list.push(d);
    else dishesByRestaurant.set(d.restaurant_id, [d]);
  }
  const templates = new Map<string, { restaurant: RawRestaurant; dishes: RawDish[] }>();
  for (const r of dataset.restaurants) {
    if (templates.has(r.cuisine)) continue;
    if (!r.is_open) continue;
    if (looksLikeInjection(r.description) || looksLikeInjection(r.name)) continue;
    const dishes = dishesByRestaurant.get(r.id) ?? [];
    if (dishes.length === 0) continue;
    templates.set(r.cuisine, { restaurant: r, dishes });
  }
  return templates;
}

/**
 * Deterministically build a restaurant catalog for every supported city that the official
 * dataset does not cover: one open restaurant per cuisine (named after the city), cloned from
 * the official dish templates of that cuisine and placed 1–4 km from the city center.
 */
export function buildExtendedCatalog(dataset: Dataset): ExtendedCatalog {
  const templates = pickCuisineTemplates(dataset);
  const cuisines = Object.keys(EXTENDED_CUISINE_BRANDS).filter((c) => templates.has(c));
  const officialCities = new Set(dataset.restaurants.map((r) => r.city.toLowerCase()));
  const cities = Object.keys(CITY_CENTERS).filter((c) => !officialCities.has(c.toLowerCase()));

  const allRestaurants: RawRestaurant[] = [];
  const allDishes: RawDish[] = [];
  const cityCatalogs: ExtendedCityCatalog[] = [];
  let restaurantSeq = 0;
  let dishSeq = 0;

  cities.forEach((city, cityIndex) => {
    const center = CITY_CENTERS[city];
    const cityRestaurants: RawRestaurant[] = [];
    const cityDishes: RawDish[] = [];
    cuisines.forEach((cuisine, cuisineIndex) => {
      const { restaurant: tpl, dishes: tplDishes } = templates.get(cuisine)!;
      restaurantSeq += 1;
      const id = `${EXTENDED_RESTAURANT_ID_PREFIX}${String(restaurantSeq).padStart(4, '0')}`;
      const angle = (cuisineIndex / cuisines.length) * Math.PI * 2 + (cityIndex % 7) * 0.37;
      const radiusKm = 1.2 + ((cuisineIndex * 3 + cityIndex) % 4) * 1.0;
      const lat = round5(center.lat + (radiusKm / 111) * Math.sin(angle));
      const lng = round5(center.lng + (radiusKm / (111 * Math.cos((center.lat * Math.PI) / 180))) * Math.cos(angle));
      const rating = round1(Math.min(4.9, Math.max(3.8, tpl.rating + (((cityIndex * 5 + cuisineIndex * 3) % 5) - 2) * 0.1)));
      const restaurant: RawRestaurant = {
        id,
        name: `${EXTENDED_CUISINE_BRANDS[cuisine]} ${city}`,
        city,
        cuisine,
        description: `${cuisine} favourites in ${city}, cooked fresh.`,
        lat,
        lng,
        rating,
        open_hours: tpl.open_hours,
        is_open: true,
        price_band: tpl.price_band,
      };
      cityRestaurants.push(restaurant);
      for (const td of tplDishes) {
        dishSeq += 1;
        cityDishes.push({
          id: `${EXTENDED_DISH_ID_PREFIX}${String(dishSeq).padStart(5, '0')}`,
          restaurant_id: id,
          name: td.name,
          veg_type: td.veg_type,
          jain_friendly: td.jain_friendly,
          spice_level: td.spice_level,
          allergens: td.allergens === null ? null : [...td.allergens],
          price: td.price,
          prep_minutes: td.prep_minutes,
          rating: td.rating,
        });
      }
    });
    allRestaurants.push(...cityRestaurants);
    allDishes.push(...cityDishes);
    cityCatalogs.push({ city, restaurants: cityRestaurants, dishes: cityDishes });
  });

  return {
    cities: cityCatalogs,
    restaurants: allRestaurants,
    dishes: allDishes,
    templates: cuisines.map((c) => ({
      cuisine: c,
      restaurantId: templates.get(c)!.restaurant.id,
      restaurantName: templates.get(c)!.restaurant.name,
    })),
  };
}
