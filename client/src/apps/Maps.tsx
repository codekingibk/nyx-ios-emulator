import { useEffect, useRef, useState, type FormEvent } from 'react';
import * as L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Icon } from '../render';
import { api, type GeoResult } from '../lib/api';
import { cx, uid } from '../lib/util';
import { formatError } from '../os/os';
import { useOS } from '../os/store';
import { ScreenModal, Spinner, useAppData } from './shared';

const APP_ID = 'com.nyx.maps';

interface Bookmark {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

interface Selected {
  name: string;
  detail?: string;
  lat: number;
  lon: number;
  loading?: boolean;
}

const DEFAULT_PLACE: Selected = { name: 'Lagos', detail: 'Nigeria', lat: 6.5244, lon: 3.3792 };

const PIN_HTML = '<div class="maps-pin"><span></span></div>';

function sameCoords(a: { lat: number; lon: number }, b: { lat: number; lon: number }): boolean {
  return Math.abs(a.lat - b.lat) < 0.001 && Math.abs(a.lon - b.lon) < 0.001;
}

export default function Maps() {
  const [bookmarks, setBookmarks] = useAppData<Bookmark[]>(APP_ID, 'bookmarks.json', []);
  const [selected, setSelected] = useState<Selected>(() => {
    const first = bookmarks[0];
    return first ? { name: first.name, lat: first.lat, lon: first.lon } : DEFAULT_PLACE;
  });
  const [mapReady, setMapReady] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeoResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [showBookmarks, setShowBookmarks] = useState(false);

  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const searchRef = useRef<HTMLDivElement>(null);
  const pickReq = useRef(0);
  const searchReq = useRef(0);
  const clickRef = useRef<(lat: number, lon: number) => void>(() => undefined);
  const initialRef = useRef(selected);

  // Create the Leaflet map once.
  useEffect(() => {
    const el = mapEl.current;
    if (!el || mapRef.current) return undefined;
    const start = initialRef.current;
    const map = L.map(el, {
      zoomControl: false,
      attributionControl: true,
      center: [start.lat, start.lon],
      zoom: 12,
      minZoom: 2,
      maxZoom: 19,
      worldCopyJump: true,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
    }).addTo(map);
    map.on('click', (e: L.LeafletMouseEvent) => clickRef.current(e.latlng.lat, e.latlng.lng));
    const onResize = () => map.invalidateSize();
    window.addEventListener('resize', onResize);
    mapRef.current = map;
    setMapReady(true);
    // Let layout settle (app mount animation) before measuring.
    const t = window.setTimeout(() => map.invalidateSize(), 120);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', onResize);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      setMapReady(false);
    };
  }, []);

  // Keep the pin in sync with the selected place.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const icon = L.divIcon({ className: 'maps-pin-wrap', html: PIN_HTML, iconSize: [32, 42], iconAnchor: [16, 42] });
    if (markerRef.current) {
      markerRef.current.setLatLng([selected.lat, selected.lon]);
      markerRef.current.setIcon(icon);
    } else {
      markerRef.current = L.marker([selected.lat, selected.lon], { icon, keyboard: false }).addTo(map);
    }
  }, [selected.lat, selected.lon, mapReady]);

  // Close the search results when clicking elsewhere on the page.
  useEffect(() => {
    if (!resultsOpen) return undefined;
    const onDown = (e: PointerEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) setResultsOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [resultsOpen]);

  const flyTo = (s: Selected, zoom = 12) => {
    pickReq.current++;
    setSelected(s);
    const map = mapRef.current;
    if (map) map.flyTo([s.lat, s.lon], Math.max(map.getZoom(), zoom), { duration: 0.7 });
  };

  // A click on the map drops a pin and reverse-geocodes it in the background.
  clickRef.current = (lat, lon) => {
    if (lat > 85 || lat < -85) return;
    const my = ++pickReq.current;
    setSelected({ name: 'Dropped Pin', detail: `${lat.toFixed(4)}, ${lon.toFixed(5)}`, lat, lon, loading: true });
    api
      .reverse(lat, lon)
      .then((res) => {
        if (my !== pickReq.current) return;
        const a = res.address || {};
        const short = a.city || a.town || a.village || a.county || a.state || a.country || res.name.split(',')[0] || `${lat.toFixed(4)}, ${lon.toFixed(5)}`;
        setSelected({ name: short, detail: res.address && res.name ? res.name : `${lat.toFixed(4)}, ${lon.toFixed(5)}`, lat, lon });
      })
      .catch(() => {
        if (my !== pickReq.current) return;
        setSelected({ name: 'Dropped Pin', detail: `${lat.toFixed(4)}, ${lon.toFixed(5)} · address lookup unavailable`, lat, lon });
      });
  };

  const runSearch = (raw: string) => {
    const q = raw.trim();
    const my = ++searchReq.current;
    if (q.length < 2) {
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return;
    }
    setSearching(true);
    setSearchError(null);
    setResultsOpen(true);
    api
      .geoSearch(q)
      .then((res) => {
        if (my !== searchReq.current) return;
        setResults(res.results || []);
        setSearching(false);
      })
      .catch((err) => {
        if (my !== searchReq.current) return;
        setSearchError(formatError(err));
        setResults([]);
        setSearching(false);
      });
  };

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      searchReq.current++;
      setResults([]);
      setSearching(false);
      setSearchError(null);
      return undefined;
    }
    const timer = window.setTimeout(() => runSearch(q), 380);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    if (results.length > 0) chooseResult(results[0]);
    else runSearch(query);
  };

  const chooseResult = (r: GeoResult) => {
    const detail = [r.admin1, r.country].filter(Boolean).join(', ');
    setQuery(r.name);
    setResultsOpen(false);
    setSearchError(null);
    flyTo({ name: r.name, detail, lat: r.latitude, lon: r.longitude });
  };

  const isBookmarked = bookmarks.some((b) => sameCoords(b, selected));

  const toggleBookmark = () => {
    if (isBookmarked) {
      setBookmarks((prev) => prev.filter((b) => !sameCoords(b, selected)));
      useOS.getState().pushToast(`${selected.name} removed from favorites`, 'info');
    } else {
      setBookmarks((prev) => [...prev, { id: uid('b_'), name: selected.name, lat: selected.lat, lon: selected.lon }]);
      useOS.getState().pushToast(`${selected.name} saved to favorites`, 'success');
    }
  };

  const copyCoords = async () => {
    const text = `${selected.lat.toFixed(6)}, ${selected.lon.toFixed(6)}`;
    try {
      await navigator.clipboard.writeText(text);
      useOS.getState().pushToast('Coordinates copied', 'success');
    } catch {
      useOS.getState().pushToast(text, 'info');
    }
  };

  const zoom = (delta: number) => {
    const map = mapRef.current;
    if (!map) return;
    if (delta > 0) map.zoomIn();
    else map.zoomOut();
  };

  const q = query.trim();

  return (
    <div className="maps-root" data-testid="maps-app">
      <div ref={mapEl} className="maps-map" data-testid="maps-map" />

      <div className="maps-search-wrap" ref={searchRef}>
        <form className="maps-search" onSubmit={submitSearch}>
          <Icon name="search" size={16} />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setResultsOpen(true);
            }}
            onFocus={() => {
              if (q.length >= 2) setResultsOpen(true);
            }}
            placeholder="Search Maps"
            aria-label="Search Maps"
            spellCheck={false}
            autoComplete="off"
          />
          {query && (
            <button
              type="button"
              className="maps-search-clear"
              aria-label="Clear search"
              onClick={() => {
                setQuery('');
                setResults([]);
                setResultsOpen(false);
                setSearchError(null);
              }}
            >
              <Icon name="x" size={13} strokeWidth={2.4} />
            </button>
          )}
        </form>

        {resultsOpen && q.length >= 2 && (
          <div className="maps-results" data-testid="maps-results">
            {searching && (
              <div className="maps-result-note">
                <Spinner size={14} /> Searching…
              </div>
            )}
            {searchError && <div className="maps-result-note maps-result-error">{searchError}</div>}
            {!searching && !searchError && results.length === 0 && <div className="maps-result-note">No places found — search by city or place name</div>}
            {!searching &&
              results.map((r) => (
                <button key={`${r.latitude}-${r.longitude}-${r.name}`} type="button" className="maps-result" onClick={() => chooseResult(r)}>
                  <span className="maps-result-icon">
                    <Icon name="location" size={15} />
                  </span>
                  <span className="maps-result-body">
                    <span className="maps-result-name">{r.name}</span>
                    <span className="maps-result-sub">{[r.admin1, r.country].filter(Boolean).join(', ') || `${r.latitude.toFixed(2)}, ${r.longitude.toFixed(2)}`}</span>
                  </span>
                </button>
              ))}
            {!searching && !searchError && results.length > 0 && (
              <div className="maps-result-foot">Showing top result on the map · search by Open-Meteo geocoding</div>
            )}
          </div>
        )}
      </div>

      <div className="maps-top-actions">
        <button type="button" className="maps-fab" onClick={() => setShowBookmarks(true)} aria-label="Favorites" title="Favorites">
          <Icon name="list" size={18} />
          {bookmarks.length > 0 && <span className="maps-fab-badge">{bookmarks.length}</span>}
        </button>
      </div>

      <div className="maps-zoom">
        <button type="button" onClick={() => zoom(1)} aria-label="Zoom in">
          <Icon name="plus" size={18} strokeWidth={2.2} />
        </button>
        <span />
        <button type="button" onClick={() => zoom(-1)} aria-label="Zoom out">
          <Icon name="minus" size={18} strokeWidth={2.2} />
        </button>
      </div>

      <div className="maps-card" data-testid="maps-card">
        <div className="maps-card-head">
          <div className="maps-card-text">
            <div className="maps-card-title">{selected.name}</div>
            <div className="maps-card-sub">{selected.loading ? 'Looking up address…' : selected.detail || `${selected.lat.toFixed(4)}, ${selected.lon.toFixed(5)}`}</div>
          </div>
          <button
            type="button"
            className={cx('maps-star', isBookmarked && 'active')}
            onClick={toggleBookmark}
            aria-label={isBookmarked ? 'Remove from favorites' : 'Save to favorites'}
            aria-pressed={isBookmarked}
          >
            <Icon name="star" size={20} />
          </button>
        </div>
        <div className="maps-card-foot">
          <span className="maps-coords">
            {selected.lat.toFixed(5)}, {selected.lon.toFixed(5)}
          </span>
          <div className="maps-card-btns">
            <button type="button" className="maps-chip-btn" onClick={() => void copyCoords()}>
              Copy
            </button>
            <button type="button" className="maps-chip-btn" onClick={() => flyTo(selected, 14)}>
              Center
            </button>
          </div>
        </div>
      </div>

      <ScreenModal open={showBookmarks} onClose={() => setShowBookmarks(false)} title="Favorites" full>
        {bookmarks.length === 0 && (
          <div className="maps-empty">
            <Icon name="star" size={34} strokeWidth={1.4} />
            <div className="maps-empty-title">No Favorites Yet</div>
            <div className="maps-empty-text">Tap the star on a place card to save it here for quick access.</div>
          </div>
        )}
        <div className="simple-list">
          {bookmarks.map((b) => (
            <div key={b.id} className="maps-bm-row">
              <button
                type="button"
                className="maps-bm-main"
                onClick={() => {
                  setShowBookmarks(false);
                  setQuery(b.name);
                  setResults([]);
                  flyTo({ name: b.name, detail: `${b.lat.toFixed(4)}, ${b.lon.toFixed(4)}`, lat: b.lat, lon: b.lon });
                }}
              >
                <span className="maps-result-icon">
                  <Icon name="star" size={15} />
                </span>
                <span className="maps-result-body">
                  <span className="maps-result-name">{b.name}</span>
                  <span className="maps-result-sub">
                    {b.lat.toFixed(4)}, {b.lon.toFixed(4)}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="maps-bm-del"
                aria-label={`Remove ${b.name}`}
                onClick={() => {
                  setBookmarks((prev) => prev.filter((x) => x.id !== b.id));
                  useOS.getState().pushToast(`${b.name} removed`, 'info');
                }}
              >
                <Icon name="trash" size={16} />
              </button>
            </div>
          ))}
        </div>
        <div className="maps-sheet-foot">
          Maps uses live OpenStreetMap tiles and Nominatim reverse geocoding through the NyxOS backend. Search results come from Open-Meteo geocoding. A network connection is required to load new tiles.
        </div>
      </ScreenModal>
    </div>
  );
}
