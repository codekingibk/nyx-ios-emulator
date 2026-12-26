import { useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../render';
import { clamp, cx, pad2, uid } from '../lib/util';
import { playTone } from '../os/AudioBus';
import { notify } from '../os/os';
import { useOS } from '../os/store';
import { AppRoot, EmptyState, IconButton, LargeTitle, ScreenModal, Scroll, useAppData, useNow } from './shared';

const APP_ID = 'com.nyx.clock';

type Tab = 'world' | 'alarms' | 'stopwatch' | 'timer';

interface WorldCity {
  id: string;
  name: string;
  tz: string;
}

interface Alarm {
  id: string;
  time: string;
  label: string;
  enabled: boolean;
  days: number[];
  lastFired?: string;
}

const DEFAULT_CITIES: WorldCity[] = [
  { id: 'lagos', name: 'Lagos', tz: 'Africa/Lagos' },
  { id: 'london', name: 'London', tz: 'Europe/London' },
  { id: 'newyork', name: 'New York', tz: 'America/New_York' },
  { id: 'tokyo', name: 'Tokyo', tz: 'Asia/Tokyo' },
];

const CITY_LIBRARY: WorldCity[] = [
  { id: 'lagos', name: 'Lagos', tz: 'Africa/Lagos' },
  { id: 'abuja', name: 'Abuja', tz: 'Africa/Lagos' },
  { id: 'accra', name: 'Accra', tz: 'Africa/Accra' },
  { id: 'nairobi', name: 'Nairobi', tz: 'Africa/Nairobi' },
  { id: 'johannesburg', name: 'Johannesburg', tz: 'Africa/Johannesburg' },
  { id: 'cairo', name: 'Cairo', tz: 'Africa/Cairo' },
  { id: 'london', name: 'London', tz: 'Europe/London' },
  { id: 'paris', name: 'Paris', tz: 'Europe/Paris' },
  { id: 'berlin', name: 'Berlin', tz: 'Europe/Berlin' },
  { id: 'madrid', name: 'Madrid', tz: 'Europe/Madrid' },
  { id: 'rome', name: 'Rome', tz: 'Europe/Rome' },
  { id: 'istanbul', name: 'Istanbul', tz: 'Europe/Istanbul' },
  { id: 'moscow', name: 'Moscow', tz: 'Europe/Moscow' },
  { id: 'dubai', name: 'Dubai', tz: 'Asia/Dubai' },
  { id: 'mumbai', name: 'Mumbai', tz: 'Asia/Kolkata' },
  { id: 'singapore', name: 'Singapore', tz: 'Asia/Singapore' },
  { id: 'hongkong', name: 'Hong Kong', tz: 'Asia/Hong_Kong' },
  { id: 'shanghai', name: 'Shanghai', tz: 'Asia/Shanghai' },
  { id: 'seoul', name: 'Seoul', tz: 'Asia/Seoul' },
  { id: 'tokyo', name: 'Tokyo', tz: 'Asia/Tokyo' },
  { id: 'sydney', name: 'Sydney', tz: 'Australia/Sydney' },
  { id: 'auckland', name: 'Auckland', tz: 'Pacific/Auckland' },
  { id: 'newyork', name: 'New York', tz: 'America/New_York' },
  { id: 'toronto', name: 'Toronto', tz: 'America/Toronto' },
  { id: 'chicago', name: 'Chicago', tz: 'America/Chicago' },
  { id: 'losangeles', name: 'Los Angeles', tz: 'America/Los_Angeles' },
  { id: 'mexico', name: 'Mexico City', tz: 'America/Mexico_City' },
  { id: 'saopaulo', name: 'São Paulo', tz: 'America/Sao_Paulo' },
  { id: 'buenosaires', name: 'Buenos Aires', tz: 'America/Argentina/Buenos_Aires' },
];

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function tzDate(now: number, tz: string): { hour: number; minute: string; weekday: string; dateKey: string } {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(now));
    const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
    return {
      hour: Number(get('hour')),
      minute: get('minute'),
      weekday: get('weekday'),
      dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    };
  } catch {
    const d = new Date(now);
    return {
      hour: d.getHours(),
      minute: pad2(d.getMinutes()),
      weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
      dateKey: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    };
  }
}

function offsetMinutes(now: number, tz: string): number {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'shortOffset' }).formatToParts(new Date(now)).find((p) => p.type === 'timeZoneName')?.value || 'GMT';
    const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(part);
    if (!m) return 0;
    const sign = m[1] === '-' ? -1 : 1;
    return sign * (Number(m[2]) * 60 + Number(m[3] || 0));
  } catch {
    return 0;
  }
}

function localDateKey(now: number): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function formatTzTime(now: number, tz: string, use24: boolean): string {
  const t = tzDate(now, tz);
  if (use24) return `${pad2(t.hour)}:${t.minute}`;
  const h12 = t.hour % 12 === 0 ? 12 : t.hour % 12;
  return `${h12}:${t.minute} ${t.hour < 12 ? 'AM' : 'PM'}`;
}

function dayDiff(now: number, tz: string): number {
  const a = Date.parse(tzDate(now, tz).dateKey + 'T00:00:00Z');
  const b = Date.parse(localDateKey(now) + 'T00:00:00Z');
  return Math.round((a - b) / 86_400_000);
}

function dayLabel(diff: number): string {
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return diff > 0 ? `+${diff} days` : `${diff} days`;
}

function formatClock12(time: string): { time: string; period: string } {
  const [hStr, m] = time.split(':');
  const h = Number(hStr);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return { time: `${h12}:${m}`, period: h < 12 ? 'AM' : 'PM' };
}

function fmtStopwatch(ms: number): string {
  const total = Math.floor(ms / 10);
  const cs = total % 100;
  const s = Math.floor(total / 100) % 60;
  const m = Math.floor(total / 6000);
  return `${pad2(m)}:${pad2(s)}.${pad2(cs)}`;
}

function fmtCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

export default function Clock() {
  const [tab, setTab] = useState<Tab>('world');
  const [showAdd, setShowAdd] = useState(false);
  return (
    <AppRoot>
      {tab === 'world' && <WorldClock onAdd={() => setShowAdd(true)} />}
      {tab === 'alarms' && <Alarms />}
      {tab === 'stopwatch' && <Stopwatch />}
      {tab === 'timer' && <Timer />}
      <div className="tabbar">
        {(
          [
            ['world', 'World Clock', 'globe'],
            ['alarms', 'Alarms', 'alarm'],
            ['stopwatch', 'Stopwatch', 'stopwatch'],
            ['timer', 'Timer', 'timer'],
          ] as Array<[Tab, string, string]>
        ).map(([id, label, icon]) => (
          <button key={id} type="button" className={cx('tabbar-item', tab === id && 'active')} onClick={() => setTab(id)} aria-pressed={tab === id}>
            <Icon name={icon} size={22} strokeWidth={tab === id ? 2.1 : 1.7} />
            <span>{label}</span>
          </button>
        ))}
      </div>
      {tab === 'world' && showAdd && <AddCitySheet onClose={() => setShowAdd(false)} />}
    </AppRoot>
  );
}

// ---------------------------------------------------------------------------
// World Clock
// ---------------------------------------------------------------------------

function WorldClock({ onAdd }: { onAdd: () => void }) {
  const [cities, setCities] = useAppData<WorldCity[]>(APP_ID, 'world.json', DEFAULT_CITIES);
  const now = useNow(1000);
  const is24 = useOS((s) => s.settings.timeFormat === '24');
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'local';
  const localOffset = offsetMinutes(now, tz);

  return (
    <>
      <LargeTitle title="World Clock" subtitle="Cities update live, even while the app is closed" right={<IconButton name="plus" label="Add city" tone="accent" onClick={onAdd} />} />
      <Scroll>
        {cities.length === 0 && <EmptyState icon="globe" title="No Cities" text="Add a city to see its local time." />}
        {cities.map((c) => {
          const diff = dayDiff(now, c.tz);
          const delta = offsetMinutes(now, c.tz) - localOffset;
          const deltaLabel = delta === 0 ? 'Same time as you' : `${delta > 0 ? '+' : '−'}${Math.floor(Math.abs(delta) / 60)}h${Math.abs(delta) % 60 ? ` ${Math.abs(delta) % 60}m` : ''}`;
          return (
            <div key={c.id} className="wc-row">
              <div className="wc-main">
                <div className="wc-delta">{deltaLabel}</div>
                <div className="wc-name">{c.name}</div>
                <div className="wc-sub">
                  {dayLabel(diff)} · {c.tz.replace('_', ' ')}
                </div>
              </div>
              <div className="wc-time-wrap">
                <div className="wc-time">{formatTzTime(now, c.tz, is24)}</div>
                <button type="button" className="wc-remove" aria-label={`Remove ${c.name}`} onClick={() => setCities((prev) => prev.filter((x) => x.id !== c.id))}>
                  <Icon name="x" size={13} strokeWidth={2.4} />
                </button>
              </div>
            </div>
          );
        })}
      </Scroll>
    </>
  );
}

function AddCitySheet({ onClose }: { onClose: () => void }) {
  const [cities, setCities] = useAppData<WorldCity[]>(APP_ID, 'world.json', DEFAULT_CITIES);
  const [query, setQuery] = useState('');
  const now = useNow(30_000);
  const is24 = useOS((s) => s.settings.timeFormat === '24');
  const q = query.trim().toLowerCase();
  const available = CITY_LIBRARY.filter((c) => !cities.some((x) => x.id === c.id) && (!q || c.name.toLowerCase().includes(q) || c.tz.toLowerCase().includes(q)));

  return (
    <ScreenModal open onClose={onClose} title="Add City" full>
      <div style={{ padding: '0 14px 10px' }}>
        <div className="search-field" style={{ margin: 0 }}>
          <Icon name="search" size={16} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search cities" aria-label="Search cities" autoFocus />
        </div>
      </div>
      {available.length === 0 && <EmptyState icon="globe" title="All Added" text="Every city in the library is already on your World Clock." />}
      {available.map((c) => (
        <button
          key={c.id}
          type="button"
          className="simple-row"
          onClick={() => {
            setCities((prev) => [...prev, c]);
            onClose();
          }}
        >
          <span className="simple-row-body">
            <span className="simple-row-title">{c.name}</span>
            <span className="simple-row-sub">{c.tz.replace('_', ' ')}</span>
          </span>
          <span className="simple-row-value">{formatTzTime(now, c.tz, is24)}</span>
          <Icon name="plus" size={17} style={{ color: 'var(--accent)' }} />
        </button>
      ))}
    </ScreenModal>
  );
}

// ---------------------------------------------------------------------------
// Alarms
// ---------------------------------------------------------------------------

function repeatLabel(days: number[]): string {
  if (days.length === 0) return 'Never';
  if (days.length === 7) return 'Every Day';
  if (days.length === 5 && [1, 2, 3, 4, 5].every((d) => days.includes(d))) return 'Weekdays';
  if (days.length === 2 && days.includes(0) && days.includes(6)) return 'Weekends';
  return [...days].sort().map((d) => DAY_NAMES[d]).join(' ');
}

function Alarms() {
  const [alarms, setAlarms] = useAppData<Alarm[]>(APP_ID, 'alarms.json', []);
  const [editing, setEditing] = useState<Alarm | null>(null);
  const [adding, setAdding] = useState(false);
  const is24 = useOS((s) => s.settings.timeFormat === '24');
  const now = new Date();

  const sorted = useMemo(() => [...alarms].sort((a, b) => a.time.localeCompare(b.time)), [alarms]);

  const toggle = (id: string, enabled: boolean) => {
    setAlarms((prev) => prev.map((a) => (a.id === id ? { ...a, enabled, lastFired: enabled ? '' : a.lastFired } : a)));
  };

  return (
    <>
      <LargeTitle title="Alarms" subtitle={`${alarms.filter((a) => a.enabled).length} enabled`} right={<IconButton name="plus" label="Add alarm" tone="accent" onClick={() => setAdding(true)} />} />
      <Scroll>
        {sorted.length === 0 && <EmptyState icon="alarm" title="No Alarms" text="Tap + to create an alarm. Alarms fire in NyxOS even when Clock is closed." />}
        {sorted.map((a) => {
          const f = formatClock12(a.time);
          return (
            <div key={a.id} className={cx('alarm-row', !a.enabled && 'off')}>
              <button type="button" className="alarm-main" onClick={() => setEditing(a)} aria-label={`Edit alarm ${f.time} ${f.period}`}>
                <div className="alarm-time">
                  {is24 ? a.time : f.time}
                  {!is24 && <span className="alarm-period">{f.period}</span>}
                </div>
                <div className="alarm-label">
                  {a.label || 'Alarm'} · {repeatLabel(a.days)}
                </div>
              </button>
              <button type="button" role="switch" aria-checked={a.enabled} aria-label={`Toggle alarm ${f.time}`} className={cx('toggle', a.enabled && 'on')} onClick={() => toggle(a.id, !a.enabled)}>
                <span className="toggle-knob" />
              </button>
            </div>
          );
        })}
        <div className="clock-footnote">Alarms are checked every second by the NyxOS kernel. Current time: {pad2(now.getHours())}:{pad2(now.getMinutes())}:{pad2(now.getSeconds())}</div>
      </Scroll>
      {adding && (
        <AlarmSheet
          onClose={() => setAdding(false)}
          onSave={(next) => {
            setAlarms((prev) => [...prev.filter((a) => a.id !== next.id), next]);
            setAdding(false);
          }}
        />
      )}
      {editing && (
        <AlarmSheet
          alarm={editing}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            setAlarms((prev) => [...prev.filter((a) => a.id !== next.id), next]);
            setEditing(null);
          }}
          onDelete={(id) => {
            setAlarms((prev) => prev.filter((a) => a.id !== id));
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

function AlarmSheet({ alarm, onClose, onSave, onDelete }: { alarm?: Alarm; onClose: () => void; onSave: (a: Alarm) => void; onDelete?: (id: string) => void }) {
  const [time, setTime] = useState(alarm?.time || '07:00');
  const [label, setLabel] = useState(alarm?.label || '');
  const [days, setDays] = useState<number[]>(alarm?.days || []);
  const [error, setError] = useState('');

  const save = () => {
    if (!/^\d{2}:\d{2}$/.test(time)) {
      setError('Pick a valid time.');
      return;
    }
    onSave({
      id: alarm?.id || uid('a_'),
      time,
      label: label.trim().slice(0, 40),
      enabled: alarm ? alarm.enabled : true,
      days,
      lastFired: '',
    });
  };

  return (
    <ScreenModal open onClose={onClose} title={alarm ? 'Edit Alarm' : 'Add Alarm'}>
      <div className="form-field">
        <span className="form-label">Time (24-hour)</span>
        <input className="form-input" type="time" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Alarm time" />
      </div>
      <div className="form-field">
        <span className="form-label">Label</span>
        <input className="form-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Alarm" aria-label="Alarm label" maxLength={40} />
      </div>
      <div className="form-field">
        <span className="form-label">Repeat</span>
        <div className="alarm-days">
          {DAY_LETTERS.map((d, i) => (
            <button
              key={i}
              type="button"
              className={cx('alarm-day', days.includes(i) && 'active')}
              aria-pressed={days.includes(i)}
              aria-label={DAY_NAMES[i]}
              onClick={() => setDays((prev) => (prev.includes(i) ? prev.filter((x) => x !== i) : [...prev, i]))}
            >
              {d}
            </button>
          ))}
        </div>
        <div className="alarm-repeat-hint">{repeatLabel(days)}</div>
      </div>
      {error && <div className="form-error">{error}</div>}
      <div className="form-actions">
        {alarm && onDelete && (
          <button type="button" className="pill-btn pill-danger" style={{ marginRight: 'auto' }} onClick={() => onDelete(alarm.id)}>
            Delete
          </button>
        )}
        <button type="button" className="pill-btn pill-gray" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="pill-btn pill-accent" onClick={save}>
          Save
        </button>
      </div>
    </ScreenModal>
  );
}

// ---------------------------------------------------------------------------
// Stopwatch
// ---------------------------------------------------------------------------

function Stopwatch() {
  const [running, setRunning] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [laps, setLaps] = useState<number[]>([]);
  const startRef = useRef(0);
  const accRef = useRef(0);

  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => setElapsed(accRef.current + (Date.now() - startRef.current)), 29);
    return () => clearInterval(id);
  }, [running]);

  const startPause = () => {
    if (running) {
      accRef.current += Date.now() - startRef.current;
      setElapsed(accRef.current);
      setRunning(false);
    } else {
      startRef.current = Date.now();
      setRunning(true);
    }
  };

  const resetOrLap = () => {
    if (running) {
      setLaps((prev) => [elapsed, ...prev].slice(0, 50));
    } else {
      accRef.current = 0;
      setElapsed(0);
      setLaps([]);
    }
  };

  const best = laps.length > 1 ? Math.min(...laps.map((v, i) => v - (laps[i + 1] ?? 0))) : null;
  const worst = laps.length > 1 ? Math.max(...laps.map((v, i) => v - (laps[i + 1] ?? 0))) : null;

  return (
    <div className="sw-wrap">
      <div className="sw-display" data-testid="stopwatch-display">
        {fmtStopwatch(elapsed)}
      </div>
      <div className="sw-buttons">
        <button type="button" className={cx('sw-btn', running ? 'sw-stop' : 'sw-lap')} onClick={resetOrLap}>
          {running ? 'Lap' : 'Reset'}
        </button>
        <button type="button" className={cx('sw-btn', running ? 'sw-stop' : 'sw-start')} onClick={startPause}>
          {running ? 'Stop' : elapsed > 0 ? 'Resume' : 'Start'}
        </button>
      </div>
      <div className="sw-laps">
        {laps.length === 0 ? (
          <div className="sw-laps-empty">Laps appear here when you tap Lap while the stopwatch runs.</div>
        ) : (
          [...laps].map((total, i) => {
            const lapIndex = laps.length - i;
            const split = total - (laps[i + 1] ?? 0);
            return (
              <div key={lapIndex} className="sw-lap-row">
                <span>Lap {lapIndex}</span>
                <span className={cx(best !== null && split === best && laps.length > 1 && 'sw-best', worst !== null && split === worst && laps.length > 1 && 'sw-worst')}>{fmtStopwatch(split)}</span>
                <span className="sw-lap-total">{fmtStopwatch(total)}</span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Timer
// ---------------------------------------------------------------------------

const PRESETS = [60, 300, 600, 900, 1800];

function Timer() {
  const [durationSec, setDurationSec] = useState(300);
  const [remainingMs, setRemainingMs] = useState(300_000);
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(false);
  const [customMin, setCustomMin] = useState('');
  const endAtRef = useRef(0);

  useEffect(() => {
    if (!running) return undefined;
    const id = setInterval(() => {
      const left = Math.max(0, endAtRef.current - Date.now());
      setRemainingMs(left);
      if (left <= 0) {
        clearInterval(id);
        setRunning(false);
        setDone(true);
        const s = useOS.getState();
        playTone('alarm', s.settings.silent ? s.settings.volume * 0.3 : s.settings.volume);
        notify({ appId: APP_ID, title: 'Timer', body: `${fmtCountdown(durationSec * 1000)} timer finished` });
      }
    }, 120);
    return () => clearInterval(id);
  }, [running, durationSec]);

  const choosePreset = (sec: number) => {
    if (running) return;
    setDurationSec(sec);
    setRemainingMs(sec * 1000);
    setDone(false);
  };

  const applyCustom = () => {
    const mins = Number(customMin);
    if (!Number.isFinite(mins) || mins <= 0) return;
    const sec = Math.round(clamp(mins, 0.1, 1440) * 60);
    if (running) return;
    setDurationSec(sec);
    setRemainingMs(sec * 1000);
    setDone(false);
    setCustomMin('');
  };

  const startPause = () => {
    if (running) {
      setRemainingMs(Math.max(0, endAtRef.current - Date.now()));
      setRunning(false);
      return;
    }
    const left = remainingMs > 0 ? remainingMs : durationSec * 1000;
    endAtRef.current = Date.now() + left;
    setRemainingMs(left);
    setDone(false);
    setRunning(true);
  };

  const cancel = () => {
    setRunning(false);
    setDone(false);
    setRemainingMs(durationSec * 1000);
  };

  const totalMs = durationSec * 1000;
  const fraction = totalMs > 0 ? clamp(remainingMs / totalMs, 0, 1) : 1;
  const R = 92;
  const C = 2 * Math.PI * R;

  return (
    <Scroll className="timer-wrap">
      <div className="timer-ring">
        <svg viewBox="0 0 220 220" width="220" height="220" aria-hidden="true">
          <circle cx="110" cy="110" r={R} fill="none" stroke="rgba(255,255,255,.12)" strokeWidth="7" />
          <circle
            cx="110"
            cy="110"
            r={R}
            fill="none"
            stroke={done ? '#ff453a' : '#ff9f0a'}
            strokeWidth="7"
            strokeLinecap="round"
            strokeDasharray={C}
            strokeDashoffset={C * (1 - fraction)}
            transform="rotate(-90 110 110)"
            style={{ transition: 'stroke-dashoffset .2s linear' }}
          />
        </svg>
        <div className="timer-ring-center">
          <div className={cx('timer-digits', done && 'done')} data-testid="timer-display">
            {fmtCountdown(remainingMs)}
          </div>
          <div className="timer-state">{running ? 'Running' : done ? 'Finished' : remainingMs > 0 && remainingMs < totalMs ? 'Paused' : 'Ready'}</div>
        </div>
      </div>

      <div className="timer-presets">
        {PRESETS.map((sec) => (
          <button key={sec} type="button" className={cx('timer-preset', durationSec === sec && 'active')} disabled={running} onClick={() => choosePreset(sec)}>
            {sec < 60 ? `${sec}s` : `${sec / 60}m`}
          </button>
        ))}
      </div>

      <div className="timer-custom">
        <input
          className="form-input"
          type="number"
          inputMode="decimal"
          min={0.1}
          max={1440}
          step={0.5}
          placeholder="Custom minutes"
          aria-label="Custom minutes"
          value={customMin}
          onChange={(e) => setCustomMin(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') applyCustom();
          }}
          disabled={running}
        />
        <button type="button" className="pill-btn pill-gray" onClick={applyCustom} disabled={running || !customMin.trim()}>
          Set
        </button>
      </div>

      <div className="timer-actions">
        <button type="button" className="pill-btn pill-gray timer-cancel" onClick={cancel} disabled={!running && remainingMs === totalMs && !done}>
          Cancel
        </button>
        <button
          type="button"
          className={cx('pill-btn', running ? 'pill-danger' : remainingMs === 0 ? 'timer-reset-btn' : 'pill-accent', 'timer-main-btn')}
          onClick={() => {
            if (done || remainingMs === 0) {
              setRemainingMs(durationSec * 1000);
              setDone(false);
              return;
            }
            startPause();
          }}
        >
          {done || (remainingMs === 0 && !running) ? 'Reset' : running ? 'Pause' : 'Start'}
        </button>
      </div>
      <div className="clock-footnote">When the timer ends, NyxOS plays an alarm tone and posts a notification. Timers run while Clock stays open.</div>
    </Scroll>
  );
}
