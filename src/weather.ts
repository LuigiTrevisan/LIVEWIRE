/** The weather on the night of a show, from Open-Meteo (free, no account), and the moon, worked out here. */

export interface ShowWeather {
  /** Temperature at show time, °C. */
  temp: number;
  /** The day's low and high, °C. */
  min: number;
  max: number;
  /** Rain over the day, mm. */
  rain: number;
  /** WMO weather code at show time. */
  code: number;
  /** Wind at show time, km/h. */
  wind: number;
  /** The hour used for "show time", local. */
  hour: number;
  /** The place the weather is for, as the map service names it. */
  place: string;
  /** A forecast (the show has not happened yet) rather than a record. */
  forecast?: boolean;
}

const SYNODIC = 29.530588853;
const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);

/** The moon on a date: how far through its cycle (0 = new, 0.5 = full) and how much of it is lit. */
export function moonOf(date: string, hour = 21): { age: number; lit: number; phase: MoonPhase } {
  const [y, m, d] = date.split('-').map(Number);
  const days = (Date.UTC(y, m - 1, d, hour) - NEW_MOON) / 86_400_000;
  const age = (((days / SYNODIC) % 1) + 1) % 1;
  const lit = (1 - Math.cos(2 * Math.PI * age)) / 2;
  return { age, lit, phase: PHASES[Math.round(age * 8) % 8] };
}

export type MoonPhase = 'New moon' | 'Waxing crescent' | 'First quarter' | 'Waxing gibbous' | 'Full moon' | 'Waning gibbous' | 'Last quarter' | 'Waning crescent';
const PHASES: MoonPhase[] = ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'];

/** Words for a WMO weather code (the codes Open-Meteo uses). */
export function skyOf(code: number, night = true): string {
  if (code === 0) return night ? 'Clear night' : 'Clear sky';
  if (code === 1) return 'Mostly clear';
  if (code === 2) return 'Partly cloudy';
  if (code === 3) return 'Overcast';
  if (code === 45 || code === 48) return 'Fog';
  if (code >= 51 && code <= 57) return 'Drizzle';
  if (code >= 61 && code <= 67) return code >= 65 ? 'Heavy rain' : 'Rain';
  if (code >= 71 && code <= 77) return 'Snow';
  if (code >= 80 && code <= 82) return 'Rain showers';
  if (code === 85 || code === 86) return 'Snow showers';
  if (code >= 95) return 'Thunderstorm';
  return 'Unknown';
}

export interface Place { name: string; lat: number; lon: number; country?: string }

/** The best match for a city from Open-Meteo's place search, preferring the show's country. */
export function pickPlace(json: unknown, countryCode?: string | null): Place | null {
  const rows = (json as { results?: unknown })?.results;
  if (!Array.isArray(rows) || !rows.length) return null;
  const ok = rows.filter((r): r is Record<string, unknown> => !!r && typeof r === 'object' && typeof (r as Record<string, unknown>).latitude === 'number' && typeof (r as Record<string, unknown>).longitude === 'number');
  const same = countryCode ? ok.find(r => String(r.country_code ?? '').toUpperCase() === countryCode.toUpperCase()) : undefined;
  const r = same ?? (countryCode ? null : ok[0]);
  if (!r) return null;
  return { name: [r.name, r.admin1, r.country].filter(Boolean).join(', '), lat: r.latitude as number, lon: r.longitude as number, country: String(r.country_code ?? '') || undefined };
}

export const geocodeUrl = (city: string) => `https://geocoding-api.open-meteo.com/v1/search?${new URLSearchParams({ name: city, count: '10', language: 'en', format: 'json' })}`;

/**
 * Where to ask for a date's weather. Past dates come from the archive, which runs about five days behind; recent and
 * coming dates (up to two weeks ahead) come from the forecast service, which also keeps the last few weeks.
 */
export function weatherUrl(p: Place, date: string, todayIso: string): string | null {
  const days = (Date.parse(date) - Date.parse(todayIso)) / 86_400_000;
  if (!Number.isFinite(days) || days > 15) return null;
  const q = new URLSearchParams({
    latitude: String(p.lat), longitude: String(p.lon), timezone: 'auto',
    hourly: 'temperature_2m,weather_code,wind_speed_10m', daily: 'temperature_2m_max,temperature_2m_min,precipitation_sum',
  });
  if (days < -7) { q.set('start_date', date); q.set('end_date', date); return `https://archive-api.open-meteo.com/v1/archive?${q}`; }
  q.set('start_date', date); q.set('end_date', date);
  return `https://api.open-meteo.com/v1/forecast?${q}`;
}

/** Reads the weather at show time (9 pm, when most headliners are on) from an Open-Meteo answer. */
export function readWeather(json: unknown, place: string, forecast: boolean, hour = 21): ShowWeather | null {
  const j = json as { hourly?: Record<string, unknown[]>; daily?: Record<string, unknown[]> };
  const h = j?.hourly, d = j?.daily;
  if (!h || !d || !Array.isArray(h.time)) return null;
  const at = h.time.findIndex(x => typeof x === 'string' && Number(x.slice(11, 13)) === hour);
  const i = at < 0 ? h.time.length - 1 : at;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const temp = n(h.temperature_2m?.[i]), code = n(h.weather_code?.[i]), wind = n(h.wind_speed_10m?.[i]);
  const max = n(d.temperature_2m_max?.[0]), min = n(d.temperature_2m_min?.[0]), rain = n(d.precipitation_sum?.[0]);
  if (temp === null || code === null) return null;
  return { temp, code, wind: wind ?? 0, max: max ?? temp, min: min ?? temp, rain: rain ?? 0, hour, place, ...(forecast ? { forecast: true } : {}) };
}

/** The key a night's weather is kept under: the same date and city share it. */
export const weatherKey = (date: string, city: string, country?: string | null) =>
  `wx:${date}|${city.trim().toLowerCase()}|${(country ?? '').trim().toLowerCase()}`;
