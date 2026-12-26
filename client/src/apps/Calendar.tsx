import { useState, type FormEvent } from 'react';
import { Icon } from '../render';
import { cx, pad2, uid } from '../lib/util';
import { useOS } from '../os/store';
import { AppRoot, CALENDAR_COLORS, EmptyState, IconButton, LargeTitle, PillButton, ScreenModal, Scroll, useAppData } from './shared';

const APP_ID = 'com.nyx.calendar';
const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DURATIONS = [15, 30, 45, 60, 90, 120];

interface CalEvent {
  id: string;
  title: string;
  date: string;
  start: number;
  duration: number;
  location: string;
  color: string;
  notes: string;
}

interface Draft {
  id: string | null;
  title: string;
  date: string;
  start: string;
  duration: number;
  location: string;
  color: string;
  notes: string;
}

function dateKey(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y || 1970, (m || 1) - 1, d || 1);
}

function isValidKey(key: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) return false;
  const d = parseKey(key);
  return !Number.isNaN(d.getTime());
}

function minutesToTime(mins: number): string {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(mins)));
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

function timeToMinutes(t: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(t.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function formatTime(mins: number, use24: boolean): string {
  const h = Math.floor(mins / 60) % 24;
  const m = pad2(mins % 60);
  if (use24) return `${pad2(h)}:${m}`;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
}

function formatDuration(mins: number): string {
  if (mins < 60) return `${mins} min`;
  const h = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${h} hr` : `${h} hr ${rem} min`;
}

function draftFromEvent(e: CalEvent): Draft {
  return {
    id: e.id,
    title: e.title,
    date: e.date,
    start: minutesToTime(e.start),
    duration: e.duration,
    location: e.location,
    color: e.color || CALENDAR_COLORS[0],
    notes: e.notes,
  };
}

function emptyDraft(date: string): Draft {
  return { id: null, title: '', date, start: '09:00', duration: 60, location: '', color: CALENDAR_COLORS[0], notes: '' };
}

export default function Calendar() {
  const [events, setEvents] = useAppData<CalEvent[]>(APP_ID, 'events.json', []);
  const is24 = useOS((s) => s.settings.timeFormat === '24');
  const todayKey = dateKey(new Date());
  const [view, setView] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });
  const [selected, setSelected] = useState(todayKey);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const year = view.getFullYear();
  const month = view.getMonth();
  const monthLabel = `${MONTHS[month]} ${year}`;

  const byDate: Record<string, CalEvent[]> = {};
  for (const e of events) {
    if (!byDate[e.date]) byDate[e.date] = [];
    byDate[e.date].push(e);
  }
  for (const k of Object.keys(byDate)) byDate[k].sort((a, b) => a.start - b.start);

  const firstDow = new Date(year, month, 1).getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();
  const cells: Array<{ key: string; day: number; inMonth: boolean; date: Date }> = [];
  for (let i = 0; i < 42; i++) {
    let date: Date;
    let inMonth = true;
    if (i < firstDow) {
      date = new Date(year, month - 1, prevMonthDays - firstDow + i + 1);
      inMonth = false;
    } else if (i < firstDow + daysInMonth) {
      date = new Date(year, month, i - firstDow + 1);
    } else {
      date = new Date(year, month + 1, i - firstDow - daysInMonth + 1);
      inMonth = false;
    }
    cells.push({ key: dateKey(date), day: date.getDate(), inMonth, date });
  }

  const monthEvents = events.filter((e) => e.date.startsWith(`${year}-${pad2(month + 1)}-`));
  const selectedEvents = byDate[selected] || [];
  const selectedDate = parseKey(selected);
  const selectedLabel = selectedDate.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
  const isTodaySelected = selected === todayKey;

  const changeMonth = (delta: number) => setView(new Date(year, month + delta, 1));

  const goToday = () => {
    const n = new Date();
    setView(new Date(n.getFullYear(), n.getMonth(), 1));
    setSelected(dateKey(n));
  };

  const pickDay = (cell: { key: string; inMonth: boolean; date: Date }) => {
    setSelected(cell.key);
    if (!cell.inMonth) setView(new Date(cell.date.getFullYear(), cell.date.getMonth(), 1));
  };

  const openNew = () => {
    setFormError(null);
    setDraft(emptyDraft(selected));
  };

  const openEdit = (e: CalEvent) => {
    setFormError(null);
    setDraft(draftFromEvent(e));
  };

  const patchDraft = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));

  const saveDraft = (ev: FormEvent) => {
    ev.preventDefault();
    if (!draft) return;
    const title = draft.title.trim();
    if (!title) return setFormError('Give the event a title.');
    if (!isValidKey(draft.date)) return setFormError('Pick a valid date.');
    const start = timeToMinutes(draft.start);
    if (start === null) return setFormError('Pick a valid start time.');
    const duration = Math.max(5, Math.min(24 * 60, Math.round(draft.duration || 60)));
    const next: CalEvent = {
      id: draft.id || uid('e_'),
      title: title.slice(0, 90),
      date: draft.date,
      start,
      duration,
      location: draft.location.trim().slice(0, 80),
      color: draft.color,
      notes: draft.notes.trim().slice(0, 2000),
    };
    setEvents((prev) => (draft.id ? prev.map((e) => (e.id === draft.id ? next : e)) : [...prev, next]));
    const d = parseKey(draft.date);
    setSelected(draft.date);
    setView(new Date(d.getFullYear(), d.getMonth(), 1));
    setDraft(null);
    setFormError(null);
  };

  const deleteDraft = () => {
    if (!draft || !draft.id) return;
    setEvents((prev) => prev.filter((e) => e.id !== draft.id));
    setDraft(null);
    setFormError(null);
  };

  return (
    <AppRoot>
      <LargeTitle
        title={monthLabel}
        subtitle={`${monthEvents.length} ${monthEvents.length === 1 ? 'event' : 'events'} this month`}
        right={
          <>
            {!(year === new Date().getFullYear() && month === new Date().getMonth()) && (
              <button type="button" className="pill-btn pill-gray pill-small" onClick={goToday}>
                Today
              </button>
            )}
            <IconButton name="plus" label="New event" tone="accent" onClick={openNew} />
          </>
        }
      />

      <div className="cal-nav">
        <button type="button" className="cal-nav-btn" onClick={() => changeMonth(-1)} aria-label="Previous month">
          <Icon name="back" size={18} strokeWidth={2.3} />
        </button>
        <div className="cal-month-mini">
          {view.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
        </div>
        <button type="button" className="cal-nav-btn" onClick={() => changeMonth(1)} aria-label="Next month">
          <Icon name="right" size={18} strokeWidth={2.3} />
        </button>
      </div>

      <div className="cal-weekdays" aria-hidden="true">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className={cx(i === 0 || i === 6 ? 'weekend' : '')}>
            {w}
          </span>
        ))}
      </div>
      <div className="cal-grid">
        {cells.map((c) => {
          const dayEvents = byDate[c.key] || [];
          const isSel = c.key === selected;
          const isToday = c.key === todayKey;
          return (
            <button
              key={c.key}
              type="button"
              className={cx('cal-cell', !c.inMonth && 'outside', isSel && 'selected', isToday && !isSel && 'today')}
              onClick={() => pickDay(c)}
              aria-label={`${c.date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}${dayEvents.length ? `, ${dayEvents.length} events` : ''}`}
              aria-pressed={isSel}
            >
              <span className="cal-daynum">{c.day}</span>
              <span className="cal-dots">
                {dayEvents.slice(0, 3).map((e) => (
                  <i key={e.id} style={{ background: isSel ? '#fff' : e.color }} />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <div className="cal-day-head">
        <div>
          <div className="cal-day-title">{selectedLabel}</div>
          <div className="cal-day-sub">
            {isTodaySelected ? 'Today · ' : ''}
            {selectedEvents.length === 0 ? 'No events' : `${selectedEvents.length} ${selectedEvents.length === 1 ? 'event' : 'events'}`}
          </div>
        </div>
        <button type="button" className="text-btn" onClick={openNew}>
          + Add
        </button>
      </div>

      <Scroll className="cal-scroll">
        {selectedEvents.length === 0 && (
          <EmptyState icon="calendarMini" title="No Events" text={`Nothing scheduled for ${selectedLabel}. Tap + Add to create an event.`} />
        )}
        {selectedEvents.map((e) => (
          <button key={e.id} type="button" className="cal-event" onClick={() => openEdit(e)} aria-label={`Edit ${e.title}`}>
            <span className="cal-event-bar" style={{ background: e.color }} />
            <span className="cal-event-body">
              <span className="cal-event-title">{e.title}</span>
              <span className="cal-event-meta">
                <Icon name="clock" size={12} /> {formatTime(e.start, is24)} – {formatTime(e.start + e.duration, is24)} · {formatDuration(e.duration)}
              </span>
              {e.location && (
                <span className="cal-event-meta">
                  <Icon name="location" size={12} /> {e.location}
                </span>
              )}
              {e.notes && <span className="cal-event-notes">{e.notes}</span>}
            </span>
            <Icon name="right" size={15} className="row-chevron" />
          </button>
        ))}
      </Scroll>

      <ScreenModal open={!!draft} onClose={() => setDraft(null)} title={draft?.id ? 'Edit Event' : 'New Event'} full>
        {draft && (
          <form onSubmit={saveDraft} className="cal-form">
            <div className="form-field">
              <label className="form-label" htmlFor="cal-title">
                Title
              </label>
              <input
                id="cal-title"
                className="form-input"
                value={draft.title}
                onChange={(e) => patchDraft({ title: e.target.value })}
                placeholder="Event title"
                maxLength={90}
                autoFocus
              />
            </div>
            <div className="form-row-2">
              <div className="form-field">
                <label className="form-label" htmlFor="cal-date">
                  Date
                </label>
                <input id="cal-date" className="form-input" type="date" value={draft.date} onChange={(e) => patchDraft({ date: e.target.value })} />
              </div>
              <div className="form-field">
                <label className="form-label" htmlFor="cal-start">
                  Starts
                </label>
                <input id="cal-start" className="form-input" type="time" value={draft.start} onChange={(e) => patchDraft({ start: e.target.value })} />
              </div>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="cal-duration">
                Duration
              </label>
              <select
                id="cal-duration"
                className="form-input"
                value={draft.duration}
                onChange={(e) => patchDraft({ duration: Number(e.target.value) })}
              >
                {DURATIONS.map((d) => (
                  <option key={d} value={d}>
                    {formatDuration(d)}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="cal-location">
                Location
              </label>
              <input
                id="cal-location"
                className="form-input"
                value={draft.location}
                onChange={(e) => patchDraft({ location: e.target.value })}
                placeholder="Optional"
                maxLength={80}
              />
            </div>
            <div className="form-field">
              <span className="form-label">Colour</span>
              <div className="cal-colors" role="group" aria-label="Event colour">
                {CALENDAR_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={cx('cal-color', draft.color === c && 'active')}
                    style={{ background: c }}
                    onClick={() => patchDraft({ color: c })}
                    aria-label={`Colour ${c}`}
                    aria-pressed={draft.color === c}
                  >
                    {draft.color === c && <Icon name="check" size={14} strokeWidth={3} />}
                  </button>
                ))}
              </div>
            </div>
            <div className="form-field">
              <label className="form-label" htmlFor="cal-notes">
                Notes
              </label>
              <textarea
                id="cal-notes"
                className="form-input cal-notes"
                value={draft.notes}
                onChange={(e) => patchDraft({ notes: e.target.value })}
                placeholder="Optional notes"
                maxLength={2000}
              />
            </div>
            {formError && (
              <div className="form-error" role="alert">
                {formError}
              </div>
            )}
            <div className="form-actions">
              {draft.id && (
                <PillButton tone="danger" onClick={deleteDraft}>
                  Delete Event
                </PillButton>
              )}
              <PillButton tone="gray" onClick={() => setDraft(null)}>
                Cancel
              </PillButton>
              <PillButton type="submit">Save</PillButton>
            </div>
          </form>
        )}
      </ScreenModal>
    </AppRoot>
  );
}
