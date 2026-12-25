import { describe, expect, it } from 'vitest';
import { CITY_CENTERS } from '@twiggy/shared';
import {
  EXTENDED_DISH_ID_PREFIX,
  EXTENDED_RESTAURANT_ID_PREFIX,
  buildExtendedCatalog,
  haversineKm,
  loadDataset,
  looksLikeInjection,
  pickCuisineTemplates,
} from '@twiggy/core';

const dataset = loadDataset();
const catalog = buildExtendedCatalog(dataset);
const officialCityKeys = new Set(dataset.restaurants.map((r) => r.city.toLowerCase()));
const expectedNewCities = Object.keys(CITY_CENTERS).filter((c) => !officialCityKeys.has(c.toLowerCase()));

describe('extended India-wide catalog', () => {
  it('covers every supported city with at least one generated restaurant', () => {
    const covered = new Set([
      ...dataset.restaurants.map((r) => r.city.toLowerCase()),
      ...catalog.cities.map((c) => c.city.toLowerCase()),
    ]);
    for (const city of Object.keys(CITY_CENTERS)) {
      expect(covered.has(city.toLowerCase()), city).toBe(true);
    }
    expect(catalog.cities.map((c) => c.city).sort()).toEqual([...expectedNewCities].sort());
  });

  it('generates one open restaurant per cuisine template in every new city, matching dish counts', () => {
    const templates = pickCuisineTemplates(dataset);
    expect(templates.size).toBeGreaterThanOrEqual(8);
    const cuisineCount = catalog.templates.length;
    expect(cuisineCount).toBe(templates.size);

    for (const city of catalog.cities) {
      expect(city.restaurants).toHaveLength(cuisineCount);
      expect(new Set(city.restaurants.map((r) => r.cuisine)).size).toBe(cuisineCount);
      let dishes = 0;
      for (const r of city.restaurants) {
        expect(r.city).toBe(city.city);
        expect(r.is_open).toBe(true);
        expect(r.id.startsWith(EXTENDED_RESTAURANT_ID_PREFIX)).toBe(true);
        expect(r.name).toContain(city.city);
        expect(r.description).toContain(city.city);
        const own = city.dishes.filter((d) => d.restaurant_id === r.id);
        expect(own.length).toBe(templates.get(r.cuisine)!.dishes.length);
        expect(own.length).toBeGreaterThan(0);
        dishes += own.length;
      }
      expect(dishes).toBe(city.dishes.length);
    }
    expect(catalog.restaurants).toHaveLength(catalog.cities.length * cuisineCount);
    expect(catalog.dishes.length).toBe(catalog.restaurants.length * templates.get(catalog.templates[0].cuisine)!.dishes.length);
  });

  it('never reuses official ids and has globally unique ids', () => {
    const officialRestaurantIds = new Set(dataset.restaurants.map((r) => r.id));
    const officialDishIds = new Set(dataset.dishes.map((d) => d.id));
    const restaurantIds = new Set(catalog.restaurants.map((r) => r.id));
    const dishIds = new Set(catalog.dishes.map((d) => d.id));
    expect(restaurantIds.size).toBe(catalog.restaurants.length);
    expect(dishIds.size).toBe(catalog.dishes.length);
    for (const id of restaurantIds) {
      expect(officialRestaurantIds.has(id)).toBe(false);
      expect(id.startsWith(EXTENDED_RESTAURANT_ID_PREFIX)).toBe(true);
    }
    for (const id of dishIds) {
      expect(officialDishIds.has(id)).toBe(false);
      expect(id.startsWith(EXTENDED_DISH_ID_PREFIX)).toBe(true);
    }
    for (const d of catalog.dishes) expect(restaurantIds.has(d.restaurant_id)).toBe(true);
  });

  it('clones template dishes with identical safety-relevant fields and valid values', () => {
    const templates = pickCuisineTemplates(dataset);
    const templateDishesByName = new Map<string, Map<string, (typeof dataset.dishes)[number][]>>();
    for (const [cuisine, t] of templates) {
      const byName = new Map<string, (typeof dataset.dishes)[number][]>();
      for (const d of t.dishes) {
        const list = byName.get(d.name);
        if (list) list.push(d);
        else byName.set(d.name, [d]);
      }
      templateDishesByName.set(cuisine, byName);
    }
    const restaurantById = new Map(catalog.restaurants.map((r) => [r.id, r]));

    for (const d of catalog.dishes) {
      const r = restaurantById.get(d.restaurant_id)!;
      const candidates = templateDishesByName.get(r.cuisine)?.get(d.name);
      expect(candidates, `${r.cuisine} / ${d.name}`).toBeTruthy();
      expect(
        candidates!.some(
          (c) =>
            c.veg_type === d.veg_type &&
            c.jain_friendly === d.jain_friendly &&
            c.spice_level === d.spice_level &&
            c.price === d.price &&
            c.prep_minutes === d.prep_minutes &&
            c.rating === d.rating &&
            JSON.stringify(c.allergens) === JSON.stringify(d.allergens),
        ),
        `dish ${d.id} diverges from its template`,
      ).toBe(true);
      expect(d.price).toBeGreaterThan(0);
      expect(d.prep_minutes).toBeGreaterThanOrEqual(1);
      expect(d.prep_minutes).toBeLessThanOrEqual(120);
      expect(d.rating).toBeGreaterThanOrEqual(0);
      expect(d.rating).toBeLessThanOrEqual(5);
      expect(d.allergens === null || Array.isArray(d.allergens)).toBe(true);
    }
  });

  it('places generated restaurants within delivery range of the city centre and keeps them clean', () => {
    for (const r of catalog.restaurants) {
      const center = CITY_CENTERS[r.city as keyof typeof CITY_CENTERS];
      expect(center, r.city).toBeTruthy();
      const km = haversineKm({ lat: r.lat, lng: r.lng }, center);
      expect(km, `${r.id} ${r.city}`).toBeGreaterThan(0.5);
      expect(km, `${r.id} ${r.city}`).toBeLessThan(6);
      expect(looksLikeInjection(r.description)).toBe(false);
      expect(looksLikeInjection(r.name)).toBe(false);
      expect(r.rating).toBeGreaterThanOrEqual(3.8);
      expect(r.rating).toBeLessThanOrEqual(4.9);
    }
  });

  it('builds a clean, open template per cuisine', () => {
    const templates = pickCuisineTemplates(dataset);
    for (const [cuisine, t] of templates) {
      expect(t.restaurant.cuisine).toBe(cuisine);
      expect(t.restaurant.is_open).toBe(true);
      expect(looksLikeInjection(t.restaurant.description)).toBe(false);
      expect(looksLikeInjection(t.restaurant.name)).toBe(false);
      expect(t.dishes.length).toBeGreaterThan(0);
    }
  });

  it('is fully deterministic', () => {
    const again = buildExtendedCatalog(loadDataset());
    expect(again.restaurants).toEqual(catalog.restaurants);
    expect(again.dishes).toEqual(catalog.dishes);
  });
});
