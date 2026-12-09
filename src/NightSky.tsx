import { useEffect, useState } from 'react';
import { CloudMoon } from 'lucide-react';
import { t } from './i18n';
import { api } from './api';
import { findCountry } from './locations';
import { today } from './format';
import type { ConcertEvent } from './types';
import { geocodeUrl, moonOf, pickPlace, readWeather, skyOf, weatherKey, weatherUrl, type MoonPhase, type ShowWeather } from './weather';

/** Everything already kept on the server, read once per visit. */
let kept: Promise<Record<string, { data: ShowWeather; checked: number }>> | null = null;
type Kept = Record<string, { data: ShowWeather; checked: number }>;
const keptWeather = () => (kept ??= api.facts<ShowWeather>('wx').catch((): Kept => ({})));

const countryCode = (c?: string | null) => (!c ? 'BR' : /^[A-Z]{2}$/i.test(c.trim()) ? c.trim().toUpperCase() : findCountry(c)?.code ?? null);

async function lookUp(e: ConcertEvent): Promise<ShowWeather | null> {
  const date = e.event_date!, city = e.city!;
  const key = weatherKey(date, city, e.country);
  const have = (await keptWeather())[key];
  // A record never changes; a forecast is asked again after a few hours.
  if (have && (!have.data.forecast || Date.now() - have.checked < 3 * 3600_000)) return have.data;
  const geo = await fetch(geocodeUrl(city)).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const place = pickPlace(geo, countryCode(e.country));
  if (!place) return null;
  const now = today();
  const url = weatherUrl(place, date, now);
  if (!url) return null;
  const json = await fetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
  const forecast = date >= now || (Date.parse(now) - Date.parse(date)) / 86_400_000 < 2;
  const w = readWeather(json, place.name, forecast);
  if (w) {
    void api.keepFact(key, w).catch(() => undefined);
    void keptWeather().then(m => { m[key] = { data: w, checked: Date.now() }; });
  }
  return w;
}

const phaseLabel = (p: MoonPhase): string => ({
  'New moon': t('New moon'), 'Waxing crescent': t('Waxing crescent'), 'First quarter': t('First quarter'), 'Waxing gibbous': t('Waxing gibbous'),
  'Full moon': t('Full moon'), 'Waning gibbous': t('Waning gibbous'), 'Last quarter': t('Last quarter'), 'Waning crescent': t('Waning crescent'),
})[p];
const skyLabel = (s: string): string => ({
  'Clear night': t('Clear night'), 'Clear sky': t('Clear sky'), 'Mostly clear': t('Mostly clear'), 'Partly cloudy': t('Partly cloudy'), Overcast: t('Overcast'),
  Fog: t('Fog'), Drizzle: t('Drizzle'), 'Heavy rain': t('Heavy rain'), Rain: t('Rain'), Snow: t('Snow'), 'Rain showers': t('Rain showers'),
  'Snow showers': t('Snow showers'), Thunderstorm: t('Thunderstorm'),
} as Record<string, string>)[s] ?? t('Unknown');

const MOON_ICON = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];

/** The sky on the night: weather at show time (or the forecast, for a show coming up) and the moon. */
export function NightSky({ event }: { event: ConcertEvent }) {
  const date = event.event_date;
  const [w, setW] = useState<ShowWeather | null | 'loading'>(event.city && date ? 'loading' : null);
  useEffect(() => {
    if (!event.city || !date) return;
    let live = true;
    setW('loading');
    void lookUp(event).then(r => { if (live) setW(r); }).catch(() => { if (live) setW(null); });
    return () => { live = false; };
  }, [date, event.city, event.country]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const moon = moonOf(date);
  const moonLine = `${MOON_ICON[Math.round(moon.age * 8) % 8]} ${phaseLabel(moon.phase)} · ${t('{n}% lit', { n: Math.round(moon.lit * 100) })}`;
  const weather = w && w !== 'loading' ? w : null;
  return <div className="detail-cell night-sky">
    <span><CloudMoon size={11}/> {weather && date >= today() ? t('FORECAST') : t('THE NIGHT')}</span>
    {weather
      ? <>
        <strong>{Math.round(weather.temp)}° · {skyLabel(skyOf(weather.code, weather.hour >= 18 || weather.hour < 6))}</strong>
        <small>{t('At {hour}h · low {min}°, high {max}°', { hour: weather.hour, min: Math.round(weather.min), max: Math.round(weather.max) })}{weather.rain >= 0.5 ? ` · ${t('{mm} mm of rain', { mm: Math.round(weather.rain) })}` : ''}{weather.wind >= 25 ? ` · ${t('wind {kmh} km/h', { kmh: Math.round(weather.wind) })}` : ''}</small>
      </>
      : <strong>{w === 'loading' ? t('Looking up the weather…') : moonLine}</strong>}
    {weather && <small>{moonLine}</small>}
  </div>;
}
