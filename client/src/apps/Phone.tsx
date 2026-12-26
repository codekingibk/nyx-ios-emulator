import { useEffect, useMemo, useState } from 'react';
import { Icon } from '../render';
import { cx, timeAgo, uid } from '../lib/util';
import { playTone } from '../os/AudioBus';
import { useOS } from '../os/store';
import { AppRoot, EmptyState, IconButton, LargeTitle, Scroll, useAppData, useNow } from './shared';
import { consumeDial } from './handoff';

const PHONE_APP = 'com.nyx.phone';
const CONTACTS_APP = 'com.nyx.contacts';

export interface Contact {
  id: string;
  first: string;
  last: string;
  phone: string;
  email: string;
  org: string;
  favorite: boolean;
}

interface Recent {
  id: string;
  name: string;
  phone: string;
  type: 'outgoing' | 'incoming' | 'missed';
  time: number;
  duration: number;
}

type Tab = 'favorites' | 'recents' | 'keypad';

interface CallState {
  name: string;
  phone: string;
  startedAt: number | null;
}

const PAD_KEYS: Array<{ digit: string; letters: string }> = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

export function contactName(c: { first: string; last: string }): string {
  return `${c.first} ${c.last}`.trim();
}

export function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatPhone(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/[a-z]/i.test(trimmed)) return trimmed;
  const plus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');
  if (!digits) return trimmed;
  if (plus) {
    const cc = digits.length > 10 ? digits.slice(0, digits.length - 10) : digits.slice(0, 1);
    const rest = digits.slice(cc.length);
    const groups = [rest.slice(0, 3), rest.slice(3, 6), rest.slice(6)].filter(Boolean);
    return `+${cc} ${groups.join(' ')}`.trim();
  }
  if (digits.length === 10) return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 11) return `${digits.slice(0, 1)} (${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  return trimmed;
}

export function formatCallDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${m}:${String(r).padStart(2, '0')}`;
}

function volume() {
  const s = useOS.getState();
  return s.settings.silent ? 0 : s.settings.volume;
}

export default function Phone() {
  const [tab, setTab] = useState<Tab>('favorites');
  const [contacts] = useAppData<Contact[]>(CONTACTS_APP, 'contacts.json', []);
  const [recents, setRecents] = useAppData<Recent[]>(PHONE_APP, 'recents.json', []);
  const [dialed, setDialed] = useState('');
  const [call, setCall] = useState<CallState | null>(null);
  const [handoffChecked, setHandoffChecked] = useState(false);

  const startCall = (name: string, phone: string) => {
    const clean = phone.trim();
    if (!clean) return;
    setCall((prev) => {
      if (prev) return prev;
      return { name: name.trim() || formatPhone(clean), phone: clean, startedAt: null };
    });
    playTone('ring', volume() * 0.55);
  };

  // Calls started from Contacts while this app was closed.
  useEffect(() => {
    if (handoffChecked) return;
    const req = consumeDial();
    setHandoffChecked(true);
    if (req) startCall(req.name, req.phone);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handoffChecked]);

  // Move the call from "calling…" to connected after a short ring.
  useEffect(() => {
    if (!call || call.startedAt !== null) return undefined;
    const t = setTimeout(() => {
      setCall((c) => (c && c.startedAt === null ? { ...c, startedAt: Date.now() } : c));
    }, 1900);
    return () => clearTimeout(t);
  }, [call]);

  const endCall = () => {
    if (!call) return;
    const duration = call.startedAt ? Math.max(1, Math.round((Date.now() - call.startedAt) / 1000)) : 0;
    setRecents((prev) =>
      [{ id: uid('rc_'), name: call.name, phone: call.phone, type: 'outgoing' as const, time: Date.now(), duration }, ...prev].slice(0, 60),
    );
    setCall(null);
    playTone('lock', volume());
  };

  const favorites = useMemo(() => contacts.filter((c) => c.favorite), [contacts]);
  const sortedRecents = useMemo(() => [...recents].sort((a, b) => b.time - a.time), [recents]);
  const contactFor = (phone: string) => contacts.find((c) => c.phone.replace(/\D/g, '').slice(-10) === phone.replace(/\D/g, '').slice(-10));

  const pressDigit = (d: string) => {
    if (dialed.length < 20) setDialed((v) => v + d);
    playTone('key', volume() * 0.7);
  };

  return (
    <AppRoot>
      {tab === 'favorites' && (
        <>
          <LargeTitle title="Favorites" subtitle={`${favorites.length} ${favorites.length === 1 ? 'contact' : 'contacts'}`} />
          <Scroll>
            {favorites.length === 0 && (
              <EmptyState icon="star" title="No Favorites" text="Add favorites in Contacts to reach them quickly from Phone." />
            )}
            {favorites.map((c) => (
              <div key={c.id} className="phone-row">
                <button type="button" className="phone-row-main" onClick={() => startCall(contactName(c), c.phone)}>
                  <span className="avatar phone-avatar">{initialsOf(contactName(c))}</span>
                  <span className="phone-row-text">
                    <span className="phone-row-name">{contactName(c)}</span>
                    <span className="phone-row-sub">mobile · {formatPhone(c.phone)}</span>
                  </span>
                </button>
                <button type="button" className="phone-call-btn" aria-label={`Call ${contactName(c)}`} onClick={() => startCall(contactName(c), c.phone)}>
                  <Icon name="phone" size={17} strokeWidth={1.9} />
                </button>
              </div>
            ))}
          </Scroll>
        </>
      )}

      {tab === 'recents' && (
        <>
          <LargeTitle
            title="Recents"
            subtitle={`${sortedRecents.length} ${sortedRecents.length === 1 ? 'call' : 'calls'}`}
            right={
              sortedRecents.length > 0 ? (
                <button type="button" className="text-btn" onClick={() => setRecents([])}>
                  Clear
                </button>
              ) : undefined
            }
          />
          <Scroll>
            {sortedRecents.length === 0 && <EmptyState icon="clock" title="No Recent Calls" text="Calls you make from Phone will show up here." />}
            {sortedRecents.map((r) => (
              <div key={r.id} className="phone-row">
                <button type="button" className="phone-row-main" onClick={() => startCall(r.name, r.phone)}>
                  <span className={cx('phone-rec-icon', r.type === 'missed' && 'missed')}>
                    <Icon name={r.type === 'outgoing' ? 'arrowUp' : 'arrowDown'} size={16} strokeWidth={2.1} />
                  </span>
                  <span className="phone-row-text">
                    <span className={cx('phone-row-name', r.type === 'missed' && 'missed')}>{r.name || formatPhone(r.phone)}</span>
                    <span className="phone-row-sub">
                      {r.type} · {timeAgo(r.time)}
                      {r.duration > 0 ? ` · ${formatCallDuration(r.duration)}` : ''}
                    </span>
                  </span>
                </button>
                <button type="button" className="phone-call-btn" aria-label={`Call ${r.name || r.phone} again`} onClick={() => startCall(r.name, r.phone)}>
                  <Icon name="phone" size={17} strokeWidth={1.9} />
                </button>
              </div>
            ))}
          </Scroll>
        </>
      )}

      {tab === 'keypad' && (
        <div className="keypad-screen">
          <div className="keypad-number" data-testid="dial-number">
            {dialed ? formatPhone(dialed) : <span className="keypad-placeholder">Enter a number</span>}
          </div>
          {dialed && (
            <button
              type="button"
              className="keypad-back"
              aria-label="Delete digit"
              onClick={() => {
                setDialed((v) => v.slice(0, -1));
                playTone('key', volume() * 0.5);
              }}
            >
              <Icon name="x" size={17} strokeWidth={2.2} />
            </button>
          )}
          <div className="dialpad">
            {PAD_KEYS.map((k) => (
              <button key={k.digit} type="button" className="dial-key" onClick={() => pressDigit(k.digit)} aria-label={k.digit}>
                <span className="dial-digit">{k.digit}</span>
                <span className="dial-letters">{k.letters || '\u00a0'}</span>
              </button>
            ))}
          </div>
          <button
            type="button"
            className="dial-call"
            disabled={!dialed.trim()}
            aria-label="Call"
            onClick={() => {
              const contact = contactFor(dialed);
              startCall(contact ? contactName(contact) : formatPhone(dialed), dialed);
              setDialed('');
            }}
          >
            <Icon name="phone" size={26} strokeWidth={1.9} />
          </button>
          {dialed.replace(/\D/g, '').length >= 7 && (
            <div className="keypad-match">
              {contactFor(dialed) ? `Add “${contactName(contactFor(dialed)!)}” · Mobile` : 'Add number to Contacts from the Contacts app'}
            </div>
          )}
        </div>
      )}

      <div className="tabbar">
        {(
          [
            ['favorites', 'Favorites', 'star'],
            ['recents', 'Recents', 'clock'],
            ['keypad', 'Keypad', 'grid'],
          ] as Array<[Tab, string, string]>
        ).map(([id, label, icon]) => (
          <button key={id} type="button" className={cx('tabbar-item', tab === id && 'active')} onClick={() => setTab(id)} aria-pressed={tab === id}>
            <Icon name={icon} size={22} strokeWidth={tab === id ? 2.1 : 1.7} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {call && <CallOverlay call={call} onEnd={endCall} />}
    </AppRoot>
  );
}

function CallOverlay({ call, onEnd }: { call: CallState; onEnd: () => void }) {
  const now = useNow(1000);
  const [mute, setMute] = useState(false);
  const [speaker, setSpeaker] = useState(false);
  const [keypad, setKeypad] = useState(false);
  const [extra, setExtra] = useState<string | null>(null);
  const connected = call.startedAt !== null;
  const elapsed = connected ? Math.max(0, Math.floor((now - (call.startedAt as number)) / 1000)) : 0;

  const buttons: Array<{ id: string; icon: string; label: string; active?: boolean; onClick: () => void }> = [
    { id: 'mute', icon: mute ? 'mute' : 'mic', label: mute ? 'Unmute' : 'Mute', active: mute, onClick: () => setMute((v) => !v) },
    { id: 'keypad', icon: 'grid', label: 'Keypad', active: keypad, onClick: () => setKeypad((v) => !v) },
    { id: 'speaker', icon: 'volume', label: 'Speaker', active: speaker, onClick: () => setSpeaker((v) => !v) },
    { id: 'add', icon: 'plus', label: 'Add Call', active: extra === 'add', onClick: () => setExtra((v) => (v === 'add' ? null : 'add')) },
    { id: 'facetime', icon: 'camera', label: 'FaceTime', active: extra === 'facetime', onClick: () => setExtra((v) => (v === 'facetime' ? null : 'facetime')) },
    { id: 'contacts', icon: 'user', label: 'Contacts', active: extra === 'contacts', onClick: () => setExtra((v) => (v === 'contacts' ? null : 'contacts')) },
  ];

  return (
    <div className="call-overlay" data-testid="call-overlay">
      <div className="call-top">
        <div className="avatar call-avatar">{initialsOf(call.name)}</div>
        <div className="call-name">{call.name}</div>
        <div className="call-status" data-testid="call-status">
          {connected ? formatCallDuration(elapsed) : 'calling…'}
        </div>
        <div className="call-number">{formatPhone(call.phone)}</div>
      </div>

      {keypad && <div className="call-keypad-note">Dial pad — this is a simulated call; no audio is transmitted.</div>}
      {extra === 'add' && <div className="call-keypad-note">Add Call is unavailable on a simulated line.</div>}
      {extra === 'facetime' && <div className="call-keypad-note">FaceTime is not available on this device.</div>}
      {extra === 'contacts' && <div className="call-keypad-note">Contact: {call.name}</div>}

      <div className="call-grid">
        {buttons.map((b) => (
          <button
            key={b.id}
            type="button"
            className={cx('call-btn', b.active && 'active')}
            aria-pressed={!!b.active}
            aria-label={b.label}
            onClick={b.onClick}
          >
            <span className="call-btn-icon">
              <Icon name={b.icon} size={22} strokeWidth={1.8} />
            </span>
            <span className="call-btn-label">{b.label}</span>
          </button>
        ))}
      </div>

      <button type="button" className="call-end" onClick={onEnd} aria-label="End call" data-testid="end-call">
        <Icon name="phone" size={27} strokeWidth={1.9} style={{ transform: 'rotate(135deg)' }} />
      </button>
    </div>
  );
}
