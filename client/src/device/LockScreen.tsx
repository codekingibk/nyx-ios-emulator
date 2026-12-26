import { useCallback, useEffect, useRef, useState } from 'react';
import { AppIcon, BUILTIN_META, Icon } from '../render';
import { formatClock, formatDateLong, timeAgo } from '../lib/util';
import { playTone } from '../os/AudioBus';
import { openApp, unlockDevice } from '../os/os';
import { useOS } from '../os/store';

export function LockScreen() {
  const now = new Date();
  const timeFormat = useOS((s) => s.settings.timeFormat);
  const notifications = useOS((s) => s.notifications);
  const security = useOS((s) => s.security);
  const charging = useOS((s) => s.settings.charging);
  const battery = useOS((s) => s.batteryLevel);
  const customApps = useOS((s) => s.customApps);
  const [drag, setDrag] = useState(0);
  const [askPass, setAskPass] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState(false);
  const [flashlight, setFlashlight] = useState(false);
  const dragRef = useRef<{ y: number; active: boolean; moved: number }>({ y: 0, active: false, moved: 0 });
  const startRef = useRef<HTMLDivElement>(null);
  const codeRef = useRef('');
  codeRef.current = code;

  const passcodeRequired = security.passcodeEnabled && !!security.passcode;

  const requestUnlock = useCallback(() => {
    const s = useOS.getState();
    if (s.security.passcodeEnabled && s.security.passcode) {
      setAskPass(true);
      setCode('');
      setError(false);
      setError(false);
      return;
    }
    unlockDevice();
  }, []);

  // Tick clock
  const [, setTick] = useState(0);
  useEffect(() => {
    if (askPass) return undefined;
    const t = setInterval(() => setTick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [askPass]);

  // Keyboard entry when passcode pad is shown
  useEffect(() => {
    if (!askPass) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (/^[0-9]$/.test(e.key)) pressDigit(e.key);
      else if (e.key === 'Backspace') pressDelete();
      else if (e.key === 'Escape') setAskPass(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [askPass]);

  const submitCode = (value: string) => {
    const s = useOS.getState();
    if (s.security.passcode === value) {
      setAskPass(false);
      setCode('');
      unlockDevice();
    } else {
      setError(true);
      setCode('');
      playTone('error', s.settings.volume);
      setTimeout(() => setError(false), 600);
    }
  };

  function pressDigit(d: string) {
    const next = (codeRef.current + d).slice(0, 6);
    setCode(next);
    playTone('key', useOS.getState().settings.volume);
    const pass = useOS.getState().security.passcode || '';
    if (next.length >= pass.length) {
      setTimeout(() => submitCode(next), 90);
    }
  }

  function pressDelete() {
    setCode((c) => c.slice(0, -1));
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (askPass) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    dragRef.current = { y: e.clientY, active: true, moved: 0 };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current.moved = dy;
    if (dy < 0) setDrag(Math.max(-160, dy));
  };

  const onPointerUp = () => {
    if (!dragRef.current.active) return;
    const moved = -dragRef.current.moved;
    dragRef.current.active = false;
    setDrag(0);
    if (moved > 52) requestUnlock();
  };

  const openFromLock = (appId: string) => {
    requestUnlock();
    setTimeout(() => {
      if (!useOS.getState().security.passcodeEnabled) openApp(appId);
    }, 260);
  };

  const visibleNotes = notifications.slice(0, 3);

  return (
    <div
      ref={startRef}
      className="lock-screen"
      style={{ transform: `translateY(${drag}px)`, opacity: 1 + drag / 420, transition: drag === 0 ? 'transform .28s cubic-bezier(.2,.8,.2,1), opacity .28s' : 'none' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      data-testid="lock-screen"
    >
      <div className="lock-top">
        <div className="lock-lockicon">{passcodeRequired ? <Icon name="lock" size={17} /> : <Icon name="unlock" size={17} />}</div>
        <div className="lock-date">{formatDateLong(now)}</div>
        <div className="lock-time">{formatClock(now, timeFormat === '24')}</div>
        {charging && (
          <div className="lock-charging">
            <Icon name="battery2" size={15} /> Charging · {battery}%
          </div>
        )}
      </div>

      {!askPass && visibleNotes.length > 0 && (
        <div className="lock-notifications">
          {visibleNotes.map((n) => {
            const meta = BUILTIN_META[n.appId];
            const custom = customApps[n.appId];
            const name = meta?.name || custom?.name || n.appId;
            return (
              <button
                key={n.id}
                type="button"
                className="lock-note"
                onClick={(e) => {
                  e.stopPropagation();
                  requestUnlock();
                }}
              >
                <AppIcon id={n.appId} size={34} />
                <span className="lock-note-body">
                  <span className="lock-note-head">
                    <strong>{name}</strong>
                    <em>{timeAgo(n.time)}</em>
                  </span>
                  <span className="lock-note-title">{n.title}</span>
                  <span className="lock-note-text">{n.body}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}

      {askPass && (
        <div className="passcode-screen" onPointerDown={(e) => e.stopPropagation()}>
          <div className="passcode-title">Enter Passcode</div>
          <div className={`passcode-dots ${error ? 'shake' : ''}`}>
            {Array.from({ length: Math.max(4, (security.passcode || '').length) }).map((_, i) => (
              <span key={i} className={i < code.length ? 'filled' : ''} />
            ))}
          </div>
          <div className="passcode-error">{error ? 'Wrong Passcode. Try again.' : '\u00a0'}</div>
          <div className="keypad">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
              <button key={d} type="button" className="keypad-key" onClick={() => pressDigit(d)}>
                <span className="kp-num">{d}</span>
                <span className="kp-letters">{({ '2': 'ABC', '3': 'DEF', '4': 'GHI', '5': 'JKL', '6': 'MNO', '7': 'PQRS', '8': 'TUV', '9': 'WXYZ' } as Record<string, string>)[d]}</span>
              </button>
            ))}
            <span className="keypad-empty" />
            <button type="button" className="keypad-key" onClick={() => pressDigit('0')}>
              <span className="kp-num">0</span>
            </button>
            <button type="button" className="keypad-key keypad-del" onClick={pressDelete} aria-label="Delete">
              <Icon name="back" size={22} />
            </button>
          </div>
          <button type="button" className="passcode-cancel" onClick={() => setAskPass(false)}>
            Cancel
          </button>
        </div>
      )}

      {!askPass && (
        <>
          {/* Swipe-up hint & tap fallback */}
          <button
            type="button"
            className="lock-unlock-hint"
            onClick={(e) => {
              e.stopPropagation();
              requestUnlock();
            }}
          >
            <span className="lock-grabber" />
            <span>{passcodeRequired ? 'Swipe up or tap to enter passcode' : 'Swipe up or tap to unlock'}</span>
            <Icon name="up" size={16} />
          </button>
          <div className="lock-bottom">
            <button
              type="button"
              className={`lock-quick ${flashlight ? 'active' : ''}`}
              aria-label="Flashlight"
              onClick={(e) => {
                e.stopPropagation();
                setFlashlight((v) => !v);
                useOS.getState().pushToast(flashlight ? 'Flashlight off' : 'Flashlight on', 'info');
              }}
            >
              <Icon name="flashlight" size={22} />
            </button>
            <button type="button" className="lock-quick" aria-label="Camera" onClick={(e) => { e.stopPropagation(); openFromLock('camera'); }}>
              <Icon name="camera" size={22} />
            </button>
          </div>
          {flashlight && <div className="lock-flashlight" aria-hidden="true" />}
        </>
      )}
    </div>
  );
}
