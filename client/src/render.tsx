import type { CSSProperties, ReactNode } from 'react';
import { svgToDataUrl } from './lib/util';
import type { PackageMeta } from './lib/types';
import { useOS } from './os/store';

export interface BuiltinMeta {
  id: string;
  name: string;
  accent: string;
  accent2: string;
  category: string;
  tagline: string;
  glyph: ReactNode;
}

/** Inner SVG markup (24x24 viewBox) for each built-in app icon. White glyph on a gradient tile. */
function glyphFor(id: string): ReactNode {
  switch (id) {
    case 'phone':
      return <path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1C10.61 21 3 13.39 3 4c0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z" fill="#fff" />;
    case 'messages':
      return <path d="M20 3H4c-1.1 0-2 .9-2 2v16l4-4h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z" fill="#fff" />;
    case 'safari':
      return (
        <>
          <circle cx="12" cy="12" r="9" fill="none" stroke="#fff" strokeWidth="1.6" />
          <path d="M16.2 7.8l-2.4 5.8-5.8 2.4 2.4-5.8z" fill="#fff" />
          <circle cx="12" cy="12" r="1.1" fill="#1a7ff0" />
        </>
      );
    case 'music':
      return <path d="M12 3v10.55A4 4 0 1 0 14 17V7h4V3h-6z" fill="#fff" />;
    case 'camera':
      return (
        <>
          <path d="M9 3L7.2 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.2L15 3H9z" fill="#fff" />
          <circle cx="12" cy="13" r="4.2" fill="#3a3a3c" />
          <circle cx="12" cy="13" r="2.6" fill="#8e8e93" />
          <circle cx="12" cy="13" r="1.1" fill="#1c1c1e" />
          <circle cx="18.6" cy="8.6" r="1" fill="#ff9f0a" />
        </>
      );
    case 'photos': {
      const petals = Array.from({ length: 8 }, (_, i) => (
        <ellipse key={i} cx="12" cy="6.3" rx="2.7" ry="4.8" fill="#fff" opacity={0.42 + (i % 2) * 0.18} transform={`rotate(${i * 45} 12 12)`} />
      ));
      return (
        <>
          {petals}
          <circle cx="12" cy="12" r="2.7" fill="#fff" />
        </>
      );
    }
    case 'weather':
      return (
        <>
          <circle cx="8.6" cy="8.6" r="3.9" fill="#ffd60a" />
          <path d="M17.4 19.6H8.2a4.1 4.1 0 0 1-.6-8.15A5.6 5.6 0 0 1 18.2 10.3a4.65 4.65 0 0 1-.8 9.3z" fill="#fff" />
        </>
      );
    case 'clock':
      return (
        <>
          <circle cx="12" cy="12" r="9.2" fill="#fff" />
          <path d="M12 6.8v5.5l3.6 2.1" fill="none" stroke="#1c1c1e" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="12" cy="12" r="0.9" fill="#ff9f0a" />
        </>
      );
    case 'calendar': {
      const day = new Date().getDate();
      return (
        <>
          <rect x="3.5" y="4.5" width="17" height="16" rx="3.2" fill="#fff" />
          <path d="M3.5 8a3.5 3.5 0 0 1 3.5-3.5h10A3.5 3.5 0 0 1 20.5 8v1.2h-17z" fill="#ff3b30" />
          <text x="12" y="17.6" textAnchor="middle" fontSize="8" fontWeight="700" fill="#1c1c1e" fontFamily="system-ui, sans-serif">
            {day}
          </text>
        </>
      );
    }
    case 'notes':
      return (
        <>
          <rect x="4.5" y="3.5" width="15" height="17" rx="2.8" fill="#fff" />
          <path d="M4.5 6.3A2.8 2.8 0 0 1 7.3 3.5h9.4a2.8 2.8 0 0 1 2.8 2.8V8h-15z" fill="#ffd60a" />
          <path d="M8 12h8M8 15.2h5.4" stroke="#c7c7cc" strokeWidth="1.5" strokeLinecap="round" />
        </>
      );
    case 'reminders':
      return (
        <>
          {[7, 12, 17].map((y) => (
            <circle key={y} cx="6.2" cy={y} r="1.7" fill="#fff" />
          ))}
          <path d="M10.5 7h8M10.5 12h8M10.5 17h6" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" />
        </>
      );
    case 'calculator':
      return (
        <>
          <rect x="4.5" y="2.8" width="15" height="18.4" rx="3" fill="#1c1c1e" opacity=".55" />
          <rect x="6.6" y="5" width="10.8" height="3.6" rx="1.1" fill="#fff" opacity=".9" />
          {[0, 1, 2].map((r) =>
            [0, 1, 2].map((c) => (
              <rect key={`${r}-${c}`} x={6.6 + c * 2.95} y={10.2 + r * 3.2} width="2.3" height="2.3" rx="0.7" fill={c === 2 ? '#ff9f0a' : '#fff'} opacity={c === 2 ? 1 : 0.82} />
            )),
          )}
        </>
      );
    case 'maps':
      return (
        <>
          <path d="M3 6.5L9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z" fill="#fff" opacity=".92" />
          <path d="M9 4v13.5M15 6.5V20" stroke="#34c759" strokeWidth="1.6" />
          <circle cx="12" cy="10" r="2.2" fill="#ff3b30" />
        </>
      );
    case 'mail':
      return (
        <>
          <rect x="2.8" y="5" width="18.4" height="14" rx="2.8" fill="#fff" />
          <path d="M4 7.6l8 5.7 8-5.7" fill="none" stroke="#1a7ff0" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" />
        </>
      );
    case 'contacts':
      return (
        <>
          <rect x="5.5" y="2.5" width="14.5" height="19" rx="2.6" fill="#fff" opacity=".92" />
          <circle cx="12.6" cy="9.6" r="3.3" fill="#8e8e93" />
          <path d="M6.8 19.4c.7-3 3-4.6 5.8-4.6s5.1 1.6 5.8 4.6z" fill="#8e8e93" />
          <path d="M2.6 8h2.2M2.6 12h2.2M2.6 16h2.2" stroke="#fff" strokeWidth="1.4" strokeLinecap="round" opacity=".85" />
        </>
      );
    case 'files':
      return <path d="M3 6.6A2.6 2.6 0 0 1 5.6 4h3.8l2.1 2.3h7A2.5 2.5 0 0 1 21 8.8v8.6a2.6 2.6 0 0 1-2.6 2.6H5.6A2.6 2.6 0 0 1 3 17.4z" fill="#fff" opacity=".95" />;
    case 'appstore':
      return <path d="M5.6 18.2L11.9 6l6.5 12.2M8.2 14.6h7.6" fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />;
    case 'settings':
      return (
        <>
          <path d="M19.14 12.94a7.07 7.07 0 0 0 0-1.88l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.5.5 0 0 0-.6-.22l-2.39.96a7.03 7.03 0 0 0-1.63-.94l-.36-2.54a.5.5 0 0 0-.5-.42h-3.84a.5.5 0 0 0-.5.42l-.36 2.54c-.58.23-1.13.55-1.63.94l-2.39-.96a.5.5 0 0 0-.6.22L2.65 8.84a.5.5 0 0 0 .12.64l2.03 1.58a7.07 7.07 0 0 0 0 1.88l-2.03 1.58a.5.5 0 0 0-.12.64l1.92 3.32c.13.22.39.31.6.22l2.39-.96c.5.39 1.05.71 1.63.94l.36 2.54c.04.24.25.42.5.42h3.84c.25 0 .46-.18.5-.42l.36-2.54c.58-.23 1.13-.55 1.63-.94l2.39.96c.22.09.48 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z" fill="#fff" />
        </>
      );
    default:
      return <rect x="6" y="6" width="12" height="12" rx="3" fill="#fff" />;
  }
}

export const BUILTIN_META: Record<string, BuiltinMeta> = {
  phone: { id: 'phone', name: 'Phone', accent: '#34c759', accent2: '#0f9d3f', category: 'Utilities', tagline: 'Call and dial', glyph: glyphFor('phone') },
  messages: { id: 'messages', name: 'Messages', accent: '#3ddc5f', accent2: '#12a83a', category: 'Social', tagline: 'Send messages', glyph: glyphFor('messages') },
  safari: { id: 'safari', name: 'Safari', accent: '#3ea8ff', accent2: '#0a6be0', category: 'Utilities', tagline: 'Browse the web safely', glyph: glyphFor('safari') },
  music: { id: 'music', name: 'Music', accent: '#ff5e7a', accent2: '#e0114f', category: 'Music', tagline: 'Synthesised library', glyph: glyphFor('music') },
  camera: { id: 'camera', name: 'Camera', accent: '#8e8e93', accent2: '#48484a', category: 'Photo & Video', tagline: 'Take photos', glyph: glyphFor('camera') },
  photos: { id: 'photos', name: 'Photos', accent: '#ffb340', accent2: '#f24f8b', category: 'Photo & Video', tagline: 'Your library', glyph: glyphFor('photos') },
  weather: { id: 'weather', name: 'Weather', accent: '#41b6ff', accent2: '#1467d6', category: 'Weather', tagline: 'Live forecast', glyph: glyphFor('weather') },
  clock: { id: 'clock', name: 'Clock', accent: '#3a3a3c', accent2: '#0c0c0e', category: 'Utilities', tagline: 'Alarm, stopwatch, timer', glyph: glyphFor('clock') },
  calendar: { id: 'calendar', name: 'Calendar', accent: '#ff5a52', accent2: '#d62a20', category: 'Productivity', tagline: 'Events by day', glyph: glyphFor('calendar') },
  notes: { id: 'notes', name: 'Notes', accent: '#ffd43b', accent2: '#f0a800', category: 'Productivity', tagline: 'Write it down', glyph: glyphFor('notes') },
  reminders: { id: 'reminders', name: 'Reminders', accent: '#ff8a3d', accent2: '#e85d04', category: 'Productivity', tagline: 'Lists and checklists', glyph: glyphFor('reminders') },
  calculator: { id: 'calculator', name: 'Calculator', accent: '#ff9f0a', accent2: '#c46a00', category: 'Utilities', tagline: 'Standard calculator', glyph: glyphFor('calculator') },
  maps: { id: 'maps', name: 'Maps', accent: '#4cd964', accent2: '#1f9d55', category: 'Navigation', tagline: 'Search places', glyph: glyphFor('maps') },
  mail: { id: 'mail', name: 'Mail', accent: '#2f9bff', accent2: '#0b5fd0', category: 'Productivity', tagline: 'Inbox and compose', glyph: glyphFor('mail') },
  contacts: { id: 'contacts', name: 'Contacts', accent: '#a1a1a6', accent2: '#636366', category: 'Utilities', tagline: 'Address book', glyph: glyphFor('contacts') },
  files: { id: 'files', name: 'Files', accent: '#3d9bff', accent2: '#0a5bd6', category: 'Utilities', tagline: 'Browse /var/mobile', glyph: glyphFor('files') },
  appstore: { id: 'appstore', name: 'App Store', accent: '#2f9bff', accent2: '#0a5bd6', category: 'Utilities', tagline: 'Install .nyxapp packages', glyph: glyphFor('appstore') },
  settings: { id: 'settings', name: 'Settings', accent: '#8e8e93', accent2: '#48484a', category: 'Utilities', tagline: 'Device & sync', glyph: glyphFor('settings') },
};

export const BUILTIN_CATEGORIES: Record<string, string> = {
  phone: 'Utilities',
  messages: 'Social',
  safari: 'Utilities',
  music: 'Music',
  camera: 'Photo & Video',
  photos: 'Photo & Video',
  weather: 'Weather',
  clock: 'Utilities',
  calendar: 'Productivity',
  notes: 'Productivity',
  reminders: 'Productivity',
  calculator: 'Utilities',
  maps: 'Navigation',
  mail: 'Productivity',
  contacts: 'Utilities',
  files: 'Utilities',
  appstore: 'Utilities',
  settings: 'Utilities',
};

export function customAppIconUrl(meta: PackageMeta): string | null {
  if (!meta.icon) return null;
  if (meta.icon.trim().startsWith('<svg')) return svgToDataUrl(meta.icon);
  if (meta.icon.startsWith('data:image/')) return meta.icon;
  return null;
}

interface AppIconProps {
  id: string;
  size: number;
  radius?: number;
  className?: string;
  style?: CSSProperties;
}

/** Renders a built-in or package app icon tile. */
export function AppIcon({ id, size, radius, className, style }: AppIconProps) {
  const custom = useOS((s) => s.customApps[id]);
  const meta = BUILTIN_META[id];
  const r = radius ?? Math.round(size * 0.225);
  if (meta) {
    return (
      <div
        className={`app-icon-tile ${className || ''}`}
        style={{
          width: size,
          height: size,
          borderRadius: r,
          background: `linear-gradient(165deg, ${meta.accent} 0%, ${meta.accent2} 100%)`,
          ...style,
        }}
        aria-hidden="true"
      >
        <svg viewBox="0 0 24 24" width={size * 0.62} height={size * 0.62} style={{ display: 'block', filter: 'drop-shadow(0 1px 1px rgba(0,0,0,.18))' }}>
          {meta.glyph}
        </svg>
      </div>
    );
  }
  const url = custom ? customAppIconUrl(custom) : null;
  const accent = custom?.accent || '#636366';
  return (
    <div
      className={`app-icon-tile ${className || ''}`}
      style={{ width: size, height: size, borderRadius: r, background: url ? '#0000' : `linear-gradient(165deg, ${accent}, #1c1c1e)`, overflow: 'hidden', ...style }}
      aria-hidden="true"
    >
      {url ? (
        <img src={url} alt="" width={size} height={size} style={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }} draggable={false} />
      ) : (
        <span style={{ color: '#fff', fontWeight: 700, fontSize: size * 0.42 }}>{(custom?.name || '?').slice(0, 1).toUpperCase()}</span>
      )}
    </div>
  );
}

/** UI line icons (stroke = currentColor). */
const LINES: Record<string, string> = {
  back: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  up: '<path d="M5 15l7-7 7 7"/>',
  down: '<path d="M5 9l7 7 7-7"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7"/>',
  wifi: '<path d="M3 9.5a13.5 13.5 0 0 1 18 0M6.5 13a8.5 8.5 0 0 1 11 0M10 16.4a3.9 3.9 0 0 1 4 0"/><circle cx="12" cy="19.3" r="1" fill="currentColor" stroke="none"/>',
  bluetooth: '<path d="M7 7l10 10-5 4V3l5 4L7 17"/>',
  airplane: '<path d="M12 3c.8 0 1.4.7 1.3 1.5L12.7 10l7.3 4v1.8l-7.4-1.9-.4 4.4 2.3 1.8V21L12 20l-2.5 1.2v-1l2.3-1.8-.4-4.4L4 16v-1.8l7.3-4-.6-5.5C10.6 3.7 11.2 3 12 3z"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8 10.5V7.5a4 4 0 0 1 7.5-1.8"/>',
  power: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>',
  bell: '<path d="M6 16.5V11a6 6 0 1 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/>',
  play: '<path d="M7 4.5l12 7.5-12 7.5z" fill="currentColor"/>',
  pause: '<rect x="6.5" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/><rect x="13.5" y="4.5" width="4" height="15" rx="1" fill="currentColor" stroke="none"/>',
  next: '<path d="M6 5l9 7-9 7z" fill="currentColor"/><path d="M17.5 5v14"/>',
  prev: '<path d="M18 5l-9 7 9 7z" fill="currentColor"/><path d="M6.5 5v14"/>',
  heart: '<path d="M12 20s-7.5-4.7-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.3 12 20 12 20z"/>',
  share: '<path d="M12 15V4M8 7.5L12 3.5l4 4M5 12v6.5a1.5 1.5 0 0 0 1.5 1.5h11a1.5 1.5 0 0 0 1.5-1.5V12"/>',
  edit: '<path d="M4 20h4l11-11-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  star: '<path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z"/>',
  location: '<path d="M12 21s6.5-6.2 6.5-11.5a6.5 6.5 0 1 0-13 0C5.5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.2L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.5 4.2L20 15.5M20 20v-4.5h-4.5"/>',
  down2: '<path d="M12 4v12M7 11.5L12 16.5l5-5M5 20h14"/>',
  upload: '<path d="M12 16V4M7 8.5L12 3.5l5 5M5 20h14"/>',
  cloud: '<path d="M7.5 18.5h10a4 4 0 0 0 .7-7.9A5.6 5.6 0 0 0 7.2 9.8a4.4 4.4 0 0 0 .3 8.7z"/>',
  wind: '<path d="M3 8h11a3 3 0 1 0-3-3M3 12h16a3 3 0 1 1-3 3M3 16h8a2.5 2.5 0 1 1-2.5 2.5"/>',
  drop: '<path d="M12 3.5s6 6.4 6 10.5a6 6 0 0 1-12 0c0-4.1 6-10.5 6-10.5z"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5.5M12 7.6v.2"/>',
  warning: '<path d="M12 3.5l9.5 16.5h-19z"/><path d="M12 9.5v4.5M12 17.2v.2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
  flashlight: '<path d="M8 3h8v4l-2 3v11h-4V10L8 7z"/><path d="M12 12v3"/>',
  timer: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l2.5 1.5M9 2.5h6"/>',
  alarm: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4l2.5 1.5M5 4L2.5 6.5M19 4l2.5 2.5"/>',
  stopwatch: '<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.8l2.4 1.4M10 2.5h4M12 2.5v2.2M18.5 6.5l1.5 1.5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2.2h8a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  send: '<path d="M21 3L10.5 13.5M21 3l-6.5 18-4-8.5L2 8.5z"/>',
  camera: '<path d="M4 8h3l1.5-2.5h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.6"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
  list: '<path d="M8 6.5h12M8 12h12M8 17.5h12"/><circle cx="4.2" cy="6.5" r="1" fill="currentColor"/><circle cx="4.2" cy="12" r="1" fill="currentColor"/><circle cx="4.2" cy="17.5" r="1" fill="currentColor"/>',
  arrowUp: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  arrowDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  battery: '<rect x="2.5" y="8" width="16" height="8" rx="2.2"/><path d="M21 11v2"/>',
  user: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.6 3.6-5.4 7-5.4s6.2 1.8 7 5.4"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8-8M16 7l3 3M14 9l2 2"/>',
  device: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M10.5 5h3"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2s-.8-1.7-.8-2.6c0-1 .8-1.9 2-1.9H17a4 4 0 0 0 4-4C21 6 17 3 12 3z"/><circle cx="7.8" cy="11" r="1" fill="currentColor"/><circle cx="10.5" cy="7.5" r="1" fill="currentColor"/><circle cx="15" cy="7.8" r="1" fill="currentColor"/>',
  battery2: '<rect x="2.5" y="8" width="16" height="8" rx="2.2" fill="currentColor" stroke="none"/><rect x="2.5" y="8" width="16" height="8" rx="2.2"/><path d="M21 11v2"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/>',
  calendarMini: '<rect x="3.5" y="5" width="17" height="15.5" rx="2.5"/><path d="M3.5 9.5h17M8 3v4M16 3v4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
  sync: '<path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.7 5.6L4 15.5M4 20v-4.5h4.5"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  rocket: '<path d="M12 3c3.5 2 5.5 5.5 5.5 9.5L15 15H9l-2.5-2.5C6.5 8.5 8.5 5 12 3z"/><circle cx="12" cy="9.5" r="1.6"/><path d="M9 15l-2 5 4.2-2M15 15l2 5-4.2-2"/>',
  phone: '<path d="M6.6 3.5h3l1.4 4-2 1.4a12.5 12.5 0 0 0 6.1 6.1l1.4-2 4 1.4v3a1.6 1.6 0 0 1-1.7 1.6C10.4 19.5 4.5 13.6 4 5.2A1.6 1.6 0 0 1 5.6 3.5z"/>',
  cellular: '<rect x="3" y="14.5" width="3.2" height="5.5" rx="1" fill="currentColor" stroke="none"/><rect x="7.9" y="11.5" width="3.2" height="8.5" rx="1" fill="currentColor" stroke="none"/><rect x="12.8" y="8.2" width="3.2" height="11.8" rx="1" fill="currentColor" stroke="none"/><rect x="17.7" y="4.5" width="3.2" height="15.5" rx="1" fill="currentColor" stroke="none"/>',
  reply: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/>',
  snow: '<path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M9.3 4.8L12 6.2l2.7-1.4M9.3 19.2L12 17.8l2.7 1.4"/>',
  storm: '<path d="M7 15.5h9.5a3.8 3.8 0 0 0 .5-7.56A5.3 5.3 0 0 0 6.6 8.6 3.6 3.6 0 0 0 7 15.5z"/><path d="M12.5 12.4l-2 3.4h3l-2 3.7"/>',
};

export function Icon({ name, size = 20, strokeWidth = 1.8, className, style }: { name: string; size?: number; strokeWidth?: number; className?: string; style?: CSSProperties }) {
  const inner = LINES[name] || LINES.info;
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      style={{ display: 'inline-block', flex: 'none', ...style }}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: inner }}
    />
  );
}
