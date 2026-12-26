import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth.js';
import type { Deps } from '../deps.js';
import { HttpError, asyncRoute, log } from '../http.js';
import { rateLimit } from '../ratelimit.js';

const weatherQuery = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});
const geoQuery = z.object({ q: z.string().min(1).max(80) });

interface CacheEntry {
  expires: number;
  value: unknown;
}
const cache = new Map<string, CacheEntry>();

function cached<T>(key: string, ttlMs: number, fn: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return Promise.resolve(hit.value as T);
  return fn().then((value) => {
    if (cache.size > 300) cache.clear();
    cache.set(key, { expires: Date.now() + ttlMs, value });
    return value;
  });
}

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`upstream ${res.status}`);
    return await res.json();
  } catch (err) {
    throw new HttpError(502, 'upstream_failed', `Upstream service unavailable: ${(err as Error).message}`);
  }
}

export function servicesRouter(deps: Deps): Router {
  const { db, limiters } = deps;
  const router = Router();
  const auth = requireAuth(db);
  const limited = rateLimit(limiters.geo, (req) => req.auth?.sessionId || 'anon');

  router.get(
    '/weather',
    auth,
    limited,
    asyncRoute(async (req, res) => {
      const q = weatherQuery.safeParse(req.query);
      if (!q.success) throw new HttpError(400, 'validation_error', 'lat and lon are required');
      const { lat, lon } = q.data;
      const key = `w:${lat.toFixed(2)}:${lon.toFixed(2)}`;
      const value = await cached(key, 10 * 60_000, async () => {
        const url =
          `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
          `&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,pressure_msl` +
          `&hourly=temperature_2m,weather_code,precipitation_probability` +
          `&daily=weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max,uv_index_max` +
          `&timezone=auto&forecast_days=7&wind_speed_unit=kmh`;
        return fetchJson(url, 7000);
      });
      res.setHeader('Cache-Control', 'private, max-age=120');
      res.json({ source: 'open-meteo', fetchedAt: new Date().toISOString(), forecast: value });
    }),
  );

  router.get(
    '/geo/search',
    auth,
    limited,
    asyncRoute(async (req, res) => {
      const q = geoQuery.safeParse(req.query);
      if (!q.success) throw new HttpError(400, 'validation_error', 'q is required');
      const query = q.data.q.trim();
      const key = `g:${query.toLowerCase()}`;
      const value = await cached(key, 24 * 3600_000, async () => {
        const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`;
        const data = (await fetchJson(url, 6000)) as { results?: Array<Record<string, unknown>> };
        return (data.results || []).map((r) => ({
          name: r.name,
          country: r.country,
          countryCode: r.country_code,
          admin1: r.admin1,
          latitude: r.latitude,
          longitude: r.longitude,
          timezone: r.timezone,
          population: r.population,
        }));
      });
      res.json({ results: value });
    }),
  );

  router.get(
    '/reverse',
    auth,
    limited,
    asyncRoute(async (req, res) => {
      const lat = Number(req.query.lat);
      const lon = Number(req.query.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
        throw new HttpError(400, 'validation_error', 'lat and lon are required');
      }
      try {
        const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=14`;
        const data = (await fetchJson(url, 6000)) as { display_name?: string; address?: Record<string, string> };
        res.json({ name: data.display_name || `${lat.toFixed(3)}, ${lon.toFixed(3)}`, address: data.address || {} });
      } catch (err) {
        log('warn', 'reverse geocode failed', { error: (err as Error).message });
        res.json({ name: `${lat.toFixed(3)}, ${lon.toFixed(3)}`, address: {} });
      }
    }),
  );

  return router;
}
