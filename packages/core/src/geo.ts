import { config, type AppConfig } from '@twiggy/config';

export interface GeoPoint {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;

/** Great-circle distance in kilometres between two coordinates (Haversine). */
export function haversineKm(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  const km = 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(s));
  return Math.round(km * 100) / 100;
}

/**
 * Travel time from restaurant to delivery address.
 *   travelMinutes = max(4, ceil(distanceKm / TRAVEL_SPEED_KMH × 60))
 * TRAVEL_SPEED_KMH defaults to 20 km/h (urban delivery two-wheeler average).
 */
export function travelMinutes(distanceKm: number, speedKmh: number = config.travelSpeedKmh): number {
  if (distanceKm <= 0) return 4;
  return Math.max(4, Math.ceil((distanceKm / speedKmh) * 60));
}

/** Restaurant-level prep estimate: rounded average prep time of its dishes (default 15 min). */
export function prepEstimateMinutes(prepMinutesList: number[]): number {
  if (prepMinutesList.length === 0) return 15;
  const avg = prepMinutesList.reduce((s, v) => s + v, 0) / prepMinutesList.length;
  return Math.round(avg);
}

/**
 * Documented ETA formula (minutes):
 *   eta = prepMinutes + travelMinutes(distanceKm) + DISPATCH_BUFFER_MINUTES (default 3)
 * Never ignores the travel component.
 */
export function etaMinutesFor(prepMinutes: number, distanceKm: number, cfg: AppConfig = config): number {
  return prepMinutes + travelMinutes(distanceKm, cfg.travelSpeedKmh) + cfg.dispatchBufferMinutes;
}

/** ETA for a single dish = its prep time + travel + dispatch buffer. */
export function dishEtaMinutes(prepMinutes: number, distanceKm: number, cfg: AppConfig = config): number {
  return etaMinutesFor(prepMinutes, distanceKm, cfg);
}

/** ETA for a list of dishes (used for restaurant listings and order estimates). */
export function combinedEtaMinutes(prepList: number[], distanceKm: number, cfg: AppConfig = config): number {
  if (prepList.length === 0) return etaMinutesFor(15, distanceKm, cfg);
  return etaMinutesFor(Math.max(...prepList), distanceKm, cfg);
}
