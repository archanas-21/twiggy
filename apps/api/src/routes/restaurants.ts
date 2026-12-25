import type { FastifyInstance } from 'fastify';
import {
  getDish,
  getMenu,
  getRestaurant,
  searchDishes,
  searchRestaurants,
  type DishSearchFilters,
  type RestaurantSearchFilters,
} from '@twiggy/core';
import { qBool, qNum, qStr, requireAuth, userId } from '../http';

export async function registerRestaurantRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/restaurants', { preHandler: requireAuth }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const sortByRaw = qStr(q.sortBy);
    const filters: RestaurantSearchFilters = {
      query: qStr(q.query) ?? qStr(q.q),
      city: qStr(q.city),
      cuisine: qStr(q.cuisine),
      vegOnly: qBool(q.vegOnly),
      jainOnly: qBool(q.jainOnly),
      maxPrice: qNum(q.maxPrice),
      minRating: qNum(q.minRating),
      maxEtaMinutes: qNum(q.maxEtaMinutes),
      maxPriceBand: qNum(q.maxPriceBand),
      openNow: qBool(q.openNow),
      sortBy: sortByRaw === 'rating' || sortByRaw === 'eta' || sortByRaw === 'price' || sortByRaw === 'relevance' ? sortByRaw : undefined,
      limit: qNum(q.limit),
      offset: qNum(q.offset),
    };
    return searchRestaurants(userId(request), filters);
  });

  app.get<{ Params: { id: string } }>('/api/restaurants/:id', { preHandler: requireAuth }, async (request) => {
    return getRestaurant(userId(request), request.params.id);
  });

  app.get<{ Params: { id: string } }>('/api/restaurants/:id/menu', { preHandler: requireAuth }, async (request) => {
    const q = request.query as Record<string, unknown>;
    return getMenu(userId(request), request.params.id, {
      query: qStr(q.query) ?? qStr(q.q),
      safeOnly: qBool(q.safeOnly),
    });
  });

  app.get('/api/dishes', { preHandler: requireAuth }, async (request) => {
    const q = request.query as Record<string, unknown>;
    const sortByRaw = qStr(q.sortBy);
    const filters: DishSearchFilters = {
      query: qStr(q.query) ?? qStr(q.q),
      city: qStr(q.city),
      category: qStr(q.category),
      vegOnly: qBool(q.vegOnly),
      safeOnly: qBool(q.safeOnly),
      maxPrice: qNum(q.maxPrice),
      spicy: qBool(q.spicy),
      limit: qNum(q.limit),
      sortBy: sortByRaw === 'rating' || sortByRaw === 'price' || sortByRaw === 'eta' ? sortByRaw : undefined,
    };
    return searchDishes(userId(request), filters);
  });

  app.get<{ Params: { id: string } }>('/api/dishes/:id', { preHandler: requireAuth }, async (request) => {
    return getDish(userId(request), request.params.id);
  });
}
