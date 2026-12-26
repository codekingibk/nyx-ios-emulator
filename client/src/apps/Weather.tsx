import { useEffect, useRef, useState } from 'react';
import { Icon } from '../render';
import { api, type GeoResult, type WeatherResponse } from '../lib/api';
import { cx, pad2, timeAgo, uid } from '../lib/util';
import { formatError } from '../os/os';
import { useOS } from '../os/store';
import { EmptyState, IconButton, ScreenModal, SearchField, Spinner, useAppData } from './shared';

const APP_ID = 'com.nyx.weather';

interface Place {
  id: string;
  name: string;
  country: string;
  lat: number;
  lon: number;
}

type Forecast = WeatherResponse['forecast'];

interface CacheEntry {
  fetchedAt: number;
  data: Forecast;
}

function wmoInfo(code: number, isDay = 1): { label: string; icon: string } {
  switch (code) {
    case 0:
      return { label: 'Clear sky', icon: isDay ? 'sun' : 'moon' };
    case 1:
      return { label: 'Mainly clear', icon: isDay ? 'sun' : 'moon' };
    case 2:
      return { label: 'Partly cloudy', icon: 'cloud' };
    case 3:
      return { label: 'Overcast', icon: 'cloud' };
    case 45:
    case 48:
      return { label: 'Fog', icon: 'cloud' };
    case 51:
    case 53:
    case 55:
      return { label: 'Drizzle', icon: 'drop' };
    case 56:
    case 57:
      return { label: 'Freezing drizzle', icon: 'drop' };
    case 61:
    case 63:
    case 65:
      return { label: 'Rain', icon: 'drop' };
    case 66:
    case 67:
      return { label: 'Freezing rain', icon: 'drop' };
    case 71:
    case 73:
    case 75:
    case 77:
      return { label: 'Snow', icon: 'snow' };
    case 80:
    case 81:
    case 82:
      return { label: 'Rain showers', icon: 'drop' };
    case 85:
    case 86:
      return { label: 'Snow showers', icon: 'snow' };
    case 95:
      return { label: 'Thunderstorm', icon: 'storm' };
    case 96:
    case 99:
      return { label: 'Thunderstorm with hail', icon: 'storm' };
    default:
      return { label: 'Cloudy', icon: 'cloud' };
  }
}

function weatherKind(code: number, isDay: number): string {
  if (code === 0 || code === 1) return isDay ? 'clear' : 'night';
  if (code === 2) return 'partly';
  if (code === 3) return 'cloudy';
  if (code === 45 || code === 48) return 'fog';
  if ((code >= 51 && code <= 57) || (code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 95) return 'storm';
  return 'cloudy';
}

function hourLabel(iso: string, use24: boolean, first: boolean): string {
  if (first) return 'Now';
  const h = Number(iso.slice(11, 13));
  if (use24) return `${pad2(h)}:00`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12} ${h < 12 ? 'AM' : 'PM'}`;
}

function isoTime(iso: string, use24: boolean): string {
  const h = Number(iso.slice(11, 13));
  const m = iso.slice(14, 16);
  if (use24) return `${pad2(h)}:${m}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

function deg(n: number): string {
  return `${Math.round(n)}°`;
}

export default function Weather() {
  const [places, setPlaces] = useAppData<Place[]>(APP_ID, 'places.json', []);
  const [cache, setCache] = useAppData<Record<string, CacheEntry>>(APP_ID, 'cache.json', {});
  const [activeId, setActiveId] = useState<string>(() => places[0]?.id || '');
  const [adding, setAdding] = useState(false);
  const [refreshTick, setRefreshTick] = useState(0);
  const [fetchState, setFetchState] = useState<{ key: string; loading: boolean; error: string | null }>({ key: '', loading: false, error: null });
  const is24 = useOS((s) => s.settings.timeFormat === '24');
  const online = useOS((s) => s.online);

  const activePlace = places.find((p) => p.id === activeId) || places[0] || null;
  const placeKey = activePlace ? `${activePlace.lat.toFixed(2)},${activePlace.lon.toFixed(2)}` : '';
  const lat = activePlace?.lat ?? 0;
  const lon = activePlace?.lon ?? 0;

  useEffect(() => {
    if (!activePlace) return undefined;
    let alive = true;
    setFetchState({ key: placeKey, loading: true, error: null });
    api
      .weather(lat, lon)
      .then((res) => {
        if (!alive) return;
        setCache((prev) => ({ ...prev, [placeKey]: { fetchedAt: Date.now(), data: res.forecast } }));
        setFetchState({ key: placeKey, loading: false, error: null });
      })
      .catch((err) => {
        if (!alive) return;
        setFetchState({ key: placeKey, loading: false, error: formatError(err) });
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey, refreshTick]);

  const entry = placeKey ? cache[placeKey] : undefined;
  const data = entry?.data;
  const loading = fetchState.key === placeKey && fetchState.loading;
  const error = fetchState.key === placeKey ? fetchState.error : null;

  const addPlace = (p: Place) => {
    setPlaces((prev) => (prev.some((x) => x.id === p.id) ? prev : [...prev, p]));
    setActiveId(p.id);
    setAdding(false);
  };

  const removePlace = (p: Place) => {
    if (places.length <= 1) {
      useOS.getState().pushToast('Keep at least one city in Weather', 'info');
      return;
    }
    const next = places.filter((x) => x.id !== p.id);
    setPlaces(next);
    if (activePlace?.id === p.id) setActiveId(next[0]?.id || '');
    useOS.getState().pushToast(`${p.name} removed`, 'info');
  };

  const current = data?.current;
  const info = current ? wmoInfo(current.weather_code, current.is_day) : null;
  const kind = current ? weatherKind(current.weather_code, current.is_day) : 'cloudy';
  const today = data?.daily;

  return (
    <div className={cx('weather-root', kind && `weather-kind-${kind}`)} data-kind={kind} data-testid="weather-app">
      <div className="weather-scroll">
        <div className="weather-top">
          <div className="weather-places" role="tablist" aria-label="Saved places">
            {places.map((p) => (
              <button
                key={p.id}
                type="button"
                role="tab"
                aria-selected={activePlace?.id === p.id}
                className={cx('weather-place-chip', activePlace?.id === p.id && 'active')}
                onClick={() => setActiveId(p.id)}
              >
                {p.name}
              </button>
            ))}
            <button type="button" className="weather-place-chip weather-add-chip" onClick={() => setAdding(true)} aria-label="Add city">
              <Icon name="plus" size={15} strokeWidth={2.4} />
            </button>
          </div>
          <div className="weather-actions">
            {loading && <Spinner size={15} />}
            <IconButton name="refresh" label="Refresh forecast" onClick={() => setRefreshTick((t) => t + 1)} />
          </div>
        </div>

        {!activePlace && (
          <div className="weather-center">
            <EmptyState icon="location" title="No Places" text="Add a city to see its forecast." />
            <button type="button" className="pill-btn pill-accent" onClick={() => setAdding(true)}>
              <Icon name="plus" size={15} /> Add City
            </button>
          </div>
        )}

        {activePlace && !data && !error && (
          <div className="weather-center">
            <Spinner size={26} />
            <div className="weather-loading-text">Fetching {activePlace.name} forecast…</div>
          </div>
        )}

        {activePlace && !data && error && (
          <div className="weather-center">
            <EmptyState icon="warning" title="Forecast Unavailable" text={`${error}. ${online ? 'Try again in a moment.' : 'You are offline and this city has not been cached yet.'}`} />
            <button type="button" className="pill-btn pill-accent" onClick={() => setRefreshTick((t) => t + 1)}>
              Try Again
            </button>
          </div>
        )}

        {activePlace && data && current && info && today && (
          <div className="weather-content">
            <div className="weather-hero">
              <div className="weather-city">
                {activePlace.name}
                {places.length > 1 && (
                  <button type="button" className="weather-remove-city" onClick={() => removePlace(activePlace)} aria-label={`Remove ${activePlace.name}`}>
                    <Icon name="x" size={13} strokeWidth={2.4} />
                  </button>
                )}
              </div>
              <div className="weather-country">{activePlace.country}</div>
              <div className="weather-temp" data-testid="weather-temp">
                {deg(current.temperature_2m)}
              </div>
              <div className="weather-cond">
                <Icon name={info.icon} size={19} strokeWidth={2} /> {info.label}
              </div>
              <div className="weather-hl">
                H: {deg(today.temperature_2m_max[0])} &nbsp; L: {deg(today.temperature_2m_min[0])}
              </div>
            </div>

            {(error || !online) && (
              <div className="weather-offline">
                <Icon name="cloud" size={14} /> {error ? 'Showing cached forecast — ' : ''}
                updated {timeAgo(entry.fetchedAt)}
              </div>
            )}

            <div className="weather-card weather-hourly-card">
              <div className="weather-card-head">
                <Icon name="clock" size={13} /> Hourly forecast
              </div>
              <div className="weather-hourly">
                {(() => {
                  const curHour = current.time.slice(0, 13);
                  let idx = data.hourly.time.findIndex((t) => t.slice(0, 13) === curHour);
                  if (idx < 0) idx = 0;
                  return data.hourly.time.slice(idx, idx + 24).map((t, i) => {
                    const j = idx + i;
                    const code = data.hourly.weather_code[j] ?? 0;
                    const hr = Number(t.slice(11, 13));
                    const dayNight = hr >= 6 && hr < 19 ? 1 : 0;
                    const hInfo = wmoInfo(code, dayNight);
                    const pop = data.hourly.precipitation_probability[j] ?? 0;
                    return (
                      <div key={t} className={cx('weather-hour', i === 0 && 'now')}>
                        <span className="weather-hour-time">{hourLabel(t, is24, i === 0)}</span>
                        <span className="weather-hour-icon">
                          <Icon name={hInfo.icon} size={19} strokeWidth={1.9} />
                        </span>
                        <span className="weather-hour-temp">{deg(data.hourly.temperature_2m[j] ?? 0)}</span>
                        <span className="weather-hour-pop">{pop > 5 ? `${Math.round(pop)}%` : '\u00a0'}</span>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            <div className="weather-card">
              <div className="weather-card-head">
                <Icon name="calendarMini" size={13} /> 7-day forecast
              </div>
              <div className="weather-daily">
                {today.time.map((t, i) => {
                  const code = today.weather_code[i] ?? 0;
                  const di = wmoInfo(code, 1);
                  const lo = Math.min(...today.temperature_2m_min);
                  const hi = Math.max(...today.temperature_2m_max);
                  const span = Math.max(1, hi - lo);
                  const dmin = today.temperature_2m_min[i];
                  const dmax = today.temperature_2m_max[i];
                  const left = ((dmin - lo) / span) * 100;
                  const width = Math.max(6, ((dmax - dmin) / span) * 100);
                  const dayName = i === 0 ? 'Today' : new Date(`${t}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' });
                  const pop = today.precipitation_probability_max[i] ?? 0;
                  return (
                    <div key={t} className="weather-day">
                      <span className="weather-day-name">{dayName}</span>
                      <span className="weather-day-icon">
                        <Icon name={di.icon} size={18} strokeWidth={1.9} />
                        {pop > 10 && <em>{Math.round(pop)}%</em>}
                      </span>
                      <span className="weather-day-lo">{deg(dmin)}</span>
                      <span className="weather-day-bar">
                        <i style={{ left: `${left}%`, width: `${width}%` }} />
                      </span>
                      <span className="weather-day-hi">{deg(dmax)}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="weather-details">
              <div className="weather-detail">
                <span className="weather-detail-label">Feels like</span>
                <span className="weather-detail-value">{deg(current.apparent_temperature)}</span>
                <span className="weather-detail-note">Actual {deg(current.temperature_2m)}</span>
              </div>
              <div className="weather-detail">
                <span className="weather-detail-label">Humidity</span>
                <span className="weather-detail-value">{Math.round(current.relative_humidity_2m)}%</span>
                <span className="weather-detail-note">Dew point depends on temperature</span>
              </div>
              <div className="weather-detail">
                <span className="weather-detail-label">Wind</span>
                <span className="weather-detail-value">{Math.round(current.wind_speed_10m)} km/h</span>
                <span className="weather-detail-note">10 m above ground</span>
              </div>
              <div className="weather-detail">
                <span className="weather-detail-label">Precipitation</span>
                <span className="weather-detail-value">{current.precipitation.toFixed(1)} mm</span>
                <span className="weather-detail-note">Max chance today {Math.round(today.precipitation_probability_max[0] ?? 0)}%</span>
              </div>
              <div className="weather-detail">
                <span className="weather-detail-label">UV index</span>
                <span className="weather-detail-value">{Math.round(today.uv_index_max[0] ?? 0)}</span>
                <span className="weather-detail-note">
                  {(today.uv_index_max[0] ?? 0) >= 8 ? 'Very high' : (today.uv_index_max[0] ?? 0) >= 6 ? 'High' : (today.uv_index_max[0] ?? 0) >= 3 ? 'Moderate' : 'Low'}
                </span>
              </div>
              <div className="weather-detail">
                <span className="weather-detail-label">Pressure</span>
                <span className="weather-detail-value">{Math.round(current.pressure_msl)} hPa</span>
                <span className="weather-detail-note">Mean sea level</span>
              </div>
              <div className="weather-detail">
                <span className="weather-detail-label">Sunrise</span>
                <span className="weather-detail-value">{isoTime(today.sunrise[0], is24)}</span>
                <span className="weather-detail-note">Local time</span>
              </div>
              <div className="weather-detail">
                <span className="weather-detail-label">Sunset</span>
                <span className="weather-detail-value">{isoTime(today.sunset[0], is24)}</span>
                <span className="weather-detail-note">Local time</span>
              </div>
            </div>

            <div className="weather-foot">
              Forecast data from Open-Meteo · updated {timeAgo(entry.fetchedAt)} · temperatures in °C
              {loading ? ' · refreshing…' : ''}
            </div>
          </div>
        )}
      </div>

      {adding && <AddPlaceSheet onClose={() => setAdding(false)} onAdd={addPlace} existing={places} />}
    </div>
  );
}

function AddPlaceSheet({ onClose, onAdd, existing }: { onClose: () => void; onAdd: (p: Place) => void; existing: Place[] }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqRef = useRef(0);

  useEffect(() => {
    const q = query.trim();
    const my = ++reqRef.current;
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      setError(null);
      return undefined;
    }
    setSearching(true);
    setError(null);
    const timer = setTimeout(() => {
      api
        .geoSearch(q)
        .then((res) => {
          if (my !== reqRef.current) return;
          setResults(res.results || []);
          setSearching(false);
        })
        .catch((err) => {
          if (my !== reqRef.current) return;
          setError(formatError(err));
          setResults([]);
          setSearching(false);
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [query]);

  const choose = (r: GeoResult) => {
    const same = existing.find((p) => Math.abs(p.lat - r.latitude) < 0.02 && Math.abs(p.lon - r.longitude) < 0.02);
    if (same) {
      onAdd(same);
      return;
    }
    onAdd({
      id: uid('p_'),
      name: r.name,
      country: r.country || r.admin1 || '',
      lat: r.latitude,
      lon: r.longitude,
    });
  };

  return (
    <ScreenModal open onClose={onClose} title="Add City" full>
      <SearchField value={query} onChange={setQuery} placeholder="Search for a city" />
      <div className="weather-search-meta">
        {searching ? 'Searching…' : query.trim().length >= 2 && !error ? `${results.length} ${results.length === 1 ? 'result' : 'results'}` : 'Type at least 2 letters'}
      </div>
      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}
      {!searching && !error && query.trim().length >= 2 && results.length === 0 && (
        <EmptyState icon="search" title="No Places Found" text={`Nothing matches “${query.trim()}”. Try a nearby larger city.`} />
      )}
      <div className="simple-list">
        {results.map((r) => (
          <button key={`${r.latitude}-${r.longitude}-${r.name}`} type="button" className="simple-row" onClick={() => choose(r)}>
            <span className="row-icon weather-result-icon">
              <Icon name="location" size={15} />
            </span>
            <span className="simple-row-body">
              <span className="simple-row-title">{r.name}</span>
              <span className="simple-row-sub">
                {[r.admin1, r.country].filter(Boolean).join(', ') || `${r.latitude.toFixed(2)}, ${r.longitude.toFixed(2)}`}
              </span>
            </span>
            <Icon name="plus" size={17} className="row-chevron" strokeWidth={2.2} />
          </button>
        ))}
      </div>
      <div className="weather-search-foot">
        Place search by Open-Meteo geocoding. {existing.length > 0 ? `Saved places: ${existing.map((p) => p.name).join(', ')}.` : ''}
      </div>
    </ScreenModal>
  );
}
