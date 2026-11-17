import { AMSTERDAM } from '../time/sceneTime';

export type WeatherKind = 'clear' | 'partly' | 'cloudy' | 'fog' | 'drizzle' | 'rain' | 'snow' | 'storm';

export interface DayForecast {
  kind: WeatherKind;
  max: number;
  min: number;
  rainChance: number;
}

export interface Weather {
  temp: number;
  kind: WeatherKind;
  isDay: boolean;
  cloud: number; // 0..1
  wind: number; // km/h
  today: DayForecast;
  tomorrow: DayForecast;
  updated: Date;
  live: boolean;
}

/** WMO weather code → coarse kind. */
export function kindFromCode(code: number): WeatherKind {
  if (code === 0) return 'clear';
  if (code <= 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if (code >= 51 && code <= 57) return 'drizzle';
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloudy';
}

const FALLBACK: Weather = {
  temp: 11, kind: 'partly', isDay: true, cloud: 0.35, wind: 12,
  today: { kind: 'partly', max: 12, min: 6, rainChance: 20 },
  tomorrow: { kind: 'cloudy', max: 12, min: 7, rainChance: 30 }, updated: new Date(), live: false,
};

const PRESETS: Record<string, Partial<Weather>> = {
  clear: { kind: 'clear', cloud: 0.05 },
  partly: { kind: 'partly', cloud: 0.35 },
  cloudy: { kind: 'cloudy', cloud: 0.85 },
  rain: { kind: 'rain', cloud: 1 },
};

/**
 * Live Amsterdam weather from Open-Meteo (free, no key), refreshed every 15 minutes.
 * `?weather=clear|partly|cloudy|rain` pins it for screenshots.
 */
export class WeatherService {
  current: Weather = { ...FALLBACK };
  private listeners = new Set<(w: Weather) => void>();

  constructor(params: URLSearchParams) {
    const preset = params.get('weather');
    if (preset && PRESETS[preset]) {
      this.current = { ...FALLBACK, ...PRESETS[preset], live: true };
      return;
    }
    void this.refresh();
    window.setInterval(() => void this.refresh(), 15 * 60_000);
  }

  onChange(cb: (w: Weather) => void): void {
    this.listeners.add(cb);
    cb(this.current);
  }

  private async refresh(): Promise<void> {
    const url = new URL('https://api.open-meteo.com/v1/forecast');
    url.search = new URLSearchParams({
      latitude: String(AMSTERDAM.lat),
      longitude: String(AMSTERDAM.lon),
      current: 'temperature_2m,weather_code,is_day,cloud_cover,wind_speed_10m',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: AMSTERDAM.tz,
      forecast_days: '2',
    }).toString();
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = await res.json();
      const c = j.current;
      const d = j.daily;
      this.current = {
        temp: c.temperature_2m,
        kind: kindFromCode(c.weather_code),
        isDay: c.is_day === 1,
        cloud: Math.min(1, Math.max(0, c.cloud_cover / 100)),
        wind: c.wind_speed_10m,
        today: {
          kind: kindFromCode(d.weather_code[0]),
          max: d.temperature_2m_max[0],
          min: d.temperature_2m_min[0],
          rainChance: d.precipitation_probability_max[0] ?? 0,
        },
        tomorrow: {
          kind: kindFromCode(d.weather_code[1]),
          max: d.temperature_2m_max[1],
          min: d.temperature_2m_min[1],
          rainChance: d.precipitation_probability_max[1] ?? 0,
        },
        updated: new Date(),
        live: true,
      };
      this.listeners.forEach((cb) => cb(this.current));
    } catch (err) {
      console.warn('[weather] using fallback:', err);
    }
  }
}
