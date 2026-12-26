import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '../render';
import { cx } from '../lib/util';
import { vfs } from '../os/VFS';
import { useOS } from '../os/store';

/** Subscribe to the virtual filesystem; returns the singleton for reads. */
export function useVfs() {
  useSyncExternalStore(vfs.subscribe, vfs.getVersion, vfs.getVersion);
  return vfs;
}

/** Re-renders every `ms` and returns the current time. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

export function containerPath(appId: string, file?: string): string {
  const base = `/var/mobile/Containers/Data/Application/${appId}/Documents`;
  return file ? `${base}/${file}` : base;
}

/**
 * App-local JSON document persisted in the app's sandbox container
 * (`/var/mobile/Containers/Data/Application/<appId>/Documents/<file>`).
 */
export function useAppData<T>(appId: string, file: string, initial: T): [T, (next: T | ((prev: T) => T)) => void] {
  useSyncExternalStore(vfs.subscribe, vfs.getVersion, vfs.getVersion);
  const path = containerPath(appId, file);
  const raw = vfs.readText(path);
  let data: T = initial;
  if (raw != null) {
    try {
      data = JSON.parse(raw) as T;
    } catch {
      data = initial;
    }
  }
  const dataRef = useRef(data);
  dataRef.current = data;
  const setData = useCallback(
    (next: T | ((prev: T) => T)) => {
      const value = typeof next === 'function' ? (next as (prev: T) => T)(dataRef.current) : next;
      dataRef.current = value;
      try {
        vfs.writeText(path, JSON.stringify(value), 'application/json');
      } catch (err) {
        useOS.getState().pushToast((err as Error).message || 'Storage full', 'error');
      }
    },
    [path],
  );
  return [data, setData];
}

export function useTheme(): 'light' | 'dark' {
  const appearance = useOS((s) => s.settings.appearance);
  const systemDark = useSystemDark();
  return appearance === 'auto' ? (systemDark ? 'dark' : 'light') : appearance;
}

function useSystemDark(): boolean {
  const [dark, setDark] = useState(() => {
    try {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const fn = () => setDark(mq.matches);
      mq.addEventListener('change', fn);
      return () => mq.removeEventListener('change', fn);
    } catch {
      return undefined;
    }
  }, []);
  return dark;
}

// ---------------------------------------------------------------------------
// UI primitives
// ---------------------------------------------------------------------------

export function AppRoot({ children, className, style, bleed }: { children: ReactNode; className?: string; style?: CSSProperties; bleed?: boolean }) {
  return (
    <div className={cx('app-root', bleed && 'app-root-bleed', className)} style={style}>
      {children}
    </div>
  );
}

export function NavBar({
  title,
  left,
  right,
  subtitle,
  transparent,
  onBack,
}: {
  title?: string;
  left?: ReactNode;
  right?: ReactNode;
  subtitle?: string;
  transparent?: boolean;
  onBack?: () => void;
}) {
  return (
    <div className={cx('navbar', transparent && 'navbar-transparent')}>
      <div className="navbar-side navbar-left">
        {onBack ? (
          <button className="nav-back" onClick={onBack} aria-label="Back">
            <Icon name="back" size={22} strokeWidth={2.2} />
            <span>Back</span>
          </button>
        ) : (
          left
        )}
      </div>
      <div className="navbar-title">
        <div className="navbar-title-main">{title}</div>
        {subtitle && <div className="navbar-subtitle">{subtitle}</div>}
      </div>
      <div className="navbar-side navbar-right">{right}</div>
    </div>
  );
}

export function LargeTitle({ title, subtitle, right, left }: { title: string; subtitle?: string; right?: ReactNode; left?: ReactNode }) {
  return (
    <div className="large-title-row">
      <div style={{ minWidth: 0 }}>
        <div className="large-title">{title}</div>
        {subtitle && <div className="large-subtitle">{subtitle}</div>}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        {left}
        {right}
      </div>
    </div>
  );
}

export function IconButton({ name, onClick, label, tone, disabled }: { name: string; onClick?: () => void; label: string; tone?: 'accent' | 'danger' | 'plain'; disabled?: boolean }) {
  return (
    <button className={cx('icon-btn', tone === 'accent' && 'accent', tone === 'danger' && 'danger')} onClick={onClick} aria-label={label} title={label} disabled={disabled} type="button">
      <Icon name={name} size={20} />
    </button>
  );
}

export function PillButton({ children, onClick, tone = 'accent', small, disabled, type = 'button' }: { children: ReactNode; onClick?: () => void; tone?: 'accent' | 'gray' | 'danger' | 'plain'; small?: boolean; disabled?: boolean; type?: 'button' | 'submit' }) {
  return (
    <button type={type} className={cx('pill-btn', `pill-${tone}`, small && 'pill-small')} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} className={cx('toggle', checked && 'on')} onClick={() => onChange(!checked)}>
      <span className="toggle-knob" />
    </button>
  );
}

export function Group({ children, header, footer, className }: { children: ReactNode; header?: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <div className={cx('group-wrap', className)}>
      {header && <div className="group-header">{header}</div>}
      <div className="group">{children}</div>
      {footer && <div className="group-footer">{footer}</div>}
    </div>
  );
}

export function Row({
  icon,
  iconBg,
  label,
  sub,
  value,
  right,
  onClick,
  chevron,
  danger,
  children,
  className,
}: {
  icon?: string;
  iconBg?: string;
  label?: ReactNode;
  sub?: ReactNode;
  value?: ReactNode;
  right?: ReactNode;
  onClick?: () => void;
  chevron?: boolean;
  danger?: boolean;
  children?: ReactNode;
  className?: string;
}) {
  const content = (
    <>
      {icon && (
        <span className="row-icon" style={{ background: iconBg || 'var(--accent)' }}>
          <Icon name={icon} size={15} strokeWidth={2} />
        </span>
      )}
      <span className="row-body">
        {label !== undefined && <span className={cx('row-label', danger && 'danger')}>{label}</span>}
        {sub && <span className="row-sub">{sub}</span>}
        {children}
      </span>
      {value !== undefined && <span className="row-value">{value}</span>}
      {right}
      {chevron && onClick && <Icon name="right" size={15} className="row-chevron" strokeWidth={2.4} />}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className={cx('row row-btn', className)} onClick={onClick}>
        {content}
      </button>
    );
  }
  return <div className={cx('row', className)}>{content}</div>;
}

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: Array<{ value: T; label: string }>; onChange: (v: T) => void }) {
  return (
    <div className="segmented" role="tablist">
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" aria-selected={o.value === value} className={cx('seg-item', o.value === value && 'active')} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function ScreenModal({ open, onClose, title, children, full }: { open: boolean; onClose: () => void; title?: string; children: ReactNode; full?: boolean }) {
  if (!open) return null;
  return (
    <div className="app-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('app-modal', full && 'app-modal-full')} role="dialog" aria-label={title || 'Sheet'}>
        <div className="app-modal-grip" />
        {title && (
          <div className="app-modal-head">
            <button type="button" className="text-btn" onClick={onClose}>
              Close
            </button>
            <div className="app-modal-title">{title}</div>
            <span style={{ width: 48 }} />
          </div>
        )}
        <div className="app-modal-body">{children}</div>
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, text }: { icon: string; title: string; text?: string }) {
  return (
    <div className="empty-state">
      <Icon name={icon} size={40} strokeWidth={1.4} />
      <div className="empty-title">{title}</div>
      {text && <div className="empty-text">{text}</div>}
    </div>
  );
}

export function SearchField({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <label className="search-field">
      <Icon name="search" size={16} />
      <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder || 'Search'} spellCheck={false} autoComplete="off" />
      {value && (
        <button type="button" onClick={() => onChange('')} aria-label="Clear search">
          <Icon name="x" size={14} />
        </button>
      )}
    </label>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} />;
}

/** Simple confirm dialog rendered inside an app. */
export function Confirm({
  open,
  title,
  message,
  confirmLabel = 'OK',
  destructive,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="app-modal-backdrop center" onPointerDown={(e) => e.target === e.currentTarget && onCancel()}>
      <div className="alert-box" role="alertdialog">
        <div className="alert-title">{title}</div>
        {message && <div className="alert-message">{message}</div>}
        <div className="alert-actions">
          <button type="button" className="alert-btn" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className={cx('alert-btn', destructive ? 'danger' : 'strong')} onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Scroll container for app content. */
export function Scroll({ children, className, style }: { children: ReactNode; className?: string; style?: CSSProperties }) {
  return (
    <div className={cx('app-scroll', className)} style={style}>
      {children}
    </div>
  );
}

export const APP_PHOTOS_DIR = '/var/mobile/DCIM';
export const APP_DOCUMENTS_DIR = '/var/mobile/Documents';
export const APP_DOWNLOADS_DIR = '/var/mobile/Downloads';

export const CALENDAR_COLORS = ['#0a84ff', '#30d158', '#ff9f0a', '#ff375f', '#bf5af2', '#5e5ce6', '#64d2ff'];

export function getGreeting(hour: number): string {
  if (hour < 5) return 'Good night';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 22) return 'Good evening';
  return 'Good night';
}
