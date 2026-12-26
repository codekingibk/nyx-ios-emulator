import { useEffect, useMemo, useRef, useState } from 'react';
import { getModel, OS_VERSION, PLATFORM_VERSION } from '../lib/devices';
import type { PackageMeta, PermissionName } from '../lib/types';
import { utf8Size } from '../lib/util';
import { goHome, notify, PERMISSION_LABELS, requestPermission } from './os';
import { appContainer, vfs } from './VFS';
import { resolveAppearance, useOS } from './store';

const BRIDGE_JS = `(function(){
  var pending = {}, seq = 1, listeners = {};
  function post(msg){ try { parent.postMessage(Object.assign({ __nyx: 1 }, msg), '*'); } catch(_){} }
  function request(method, params){
    return new Promise(function(resolve, reject){
      var id = 'r' + (seq++);
      pending[id] = { resolve: resolve, reject: reject };
      post({ id: id, method: method, params: params || {} });
    });
  }
  window.addEventListener('message', function(e){
    if (e.source !== parent) return;
    var d = e.data;
    if (!d || d.__nyx !== 1) return;
    if (d.id && pending[d.id]) {
      var p = pending[d.id]; delete pending[d.id];
      if (d.ok) p.resolve(d.result); else p.reject(new Error(d.error || 'Request failed'));
    } else if (d.event) {
      (listeners[d.event] || []).forEach(function(cb){ try { cb(d.payload); } catch(_){} });
    }
  });
  function clone(v){ try { return v === undefined ? null : JSON.parse(JSON.stringify(v)); } catch(_) { return null; } }
  window.nyx = {
    request: request,
    storage: {
      get: function(key){ return request('storage.get', { key: String(key) }); },
      set: function(key, value){ return request('storage.set', { key: String(key), value: clone(value) }); },
      remove: function(key){ return request('storage.remove', { key: String(key) }); }
    },
    notify: function(title, body, opts){ return request('notify', { title: String(title || ''), body: String(body || ''), opts: opts || {} }); },
    clipboard: {
      read: function(){ return request('clipboard.read'); },
      write: function(text){ return request('clipboard.write', { text: String(text) }); }
    },
    files: {
      read: function(path){ return request('files.read', { path: String(path) }); },
      write: function(path, content){ return request('files.write', { path: String(path), content: String(content) }); },
      list: function(path){ return request('files.list', { path: String(path || '') }); },
      remove: function(path){ return request('files.remove', { path: String(path) }); }
    },
    permissions: {
      request: function(name){ return request('permissions.request', { name: String(name) }); },
      status: function(name){ return request('permissions.status', { name: String(name) }); }
    },
    system: { info: function(){ return request('system.info'); } },
    close: function(){ return request('close'); },
    setTitle: function(title){ return request('setTitle', { title: String(title) }); },
    vibrate: function(pattern){ try { if (navigator.vibrate) navigator.vibrate(pattern || 10); } catch(_){} return Promise.resolve(true); },
    on: function(evt, cb){ (listeners[evt] = listeners[evt] || []).push(cb); return function(){ listeners[evt] = (listeners[evt] || []).filter(function(c){ return c !== cb; }); }; },
    ready: function(info){ post({ event: 'nyx.ready', payload: clone(info || {}) }); return Promise.resolve(true); }
  };
  post({ event: 'nyx.bridge' });
})();`;

/**
 * Inject the `window.nyx` bridge plus a platform stylesheet that reserves the status-bar strip.
 * Package documents are rendered edge to edge inside the virtual screen, so without the inset
 * their own headers collide with the clock and Dynamic Island. Packages read their colours from
 * `--bg`, which `html` already paints, so padding `html` keeps the strip seamless.
 */
export function injectBridge(html: string, statusInset = 54): string {
  const inset = Math.max(0, Math.round(statusInset));
  const platformCss =
    `<style data-nyx-platform>` +
    `html{padding-top:${inset}px !important;height:100% !important;box-sizing:border-box !important;}` +
    `</style>`;
  const tag = `${platformCss}<script data-nyx-bridge>${BRIDGE_JS}</script>`;
  if (/<head[^>]*>/i.test(html)) return html.replace(/<head([^>]*)>/i, `<head$1>${tag}`);
  if (/<html[^>]*>/i.test(html)) return html.replace(/<html([^>]*)>/i, `<html$1><head>${tag}</head>`);
  return `<!doctype html><html><head><meta charset="utf-8">${tag}</head><body>${html}</body></html>`;
}

/** Height of the status bar area a package app must stay clear of (matches Screen's `--status-h`). */
export function statusBarInset(modelId: string): number {
  const cutout = getModel(modelId).cutout;
  return cutout === 'island' ? 54 : cutout === 'notch' ? 48 : 24;
}

function sanitizeRelative(base: string, rel: string): string | null {
  const clean = rel.replace(/\\/g, '/').replace(/^\/+/, '');
  if (clean.split('/').some((s) => s === '..' || s === '.')) return null;
  if (/[\u0000-\u001f\u007f]/.test(clean)) return null;
  return `${base}/${clean}`;
}

interface Props {
  appId: string;
  html: string;
  manifest: PackageMeta;
}

export default function PackageRuntime({ appId, html, manifest }: Props) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const storageRef = useRef<Record<string, unknown>>({});
  const storageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadedRef = useRef(false);
  const pendingRef = useRef<Array<Record<string, unknown>>>([]);
  const [title, setTitle] = useState(manifest.name);
  const appearance = useOS((s) => s.settings.appearance);
  const modelId = useOS((s) => s.model);
  const theme = resolveAppearance(appearance);
  const doc = useMemo(() => injectBridge(html, statusBarInset(modelId)), [html, modelId]);
  const storagePath = `${appContainer(appId)}/Library/storage.json`;
  const docsBase = `${appContainer(appId)}/Documents`;

  // Load persistent per-app storage from VFS.
  useEffect(() => {
    loadedRef.current = false;
    const raw = vfs.readText(storagePath);
    try {
      storageRef.current = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    } catch {
      storageRef.current = {};
    }
    loadedRef.current = true;
    const queued = pendingRef.current.splice(0);
    for (const msg of queued) handleMessageRef.current(msg);
  }, [appId, storagePath]);

  const persistStorage = () => {
    if (storageTimer.current) clearTimeout(storageTimer.current);
    storageTimer.current = setTimeout(() => {
      storageTimer.current = null;
      if (!loadedRef.current) return;
      try {
        vfs.writeText(storagePath, JSON.stringify(storageRef.current), 'application/json');
      } catch {
        /* storage full */
      }
    }, 250);
  };

  const respond = (id: string, ok: boolean, payload: unknown) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    if (ok) win.postMessage({ __nyx: 1, id, ok: true, result: payload ?? null }, '*');
    else win.postMessage({ __nyx: 1, id, ok: false, error: typeof payload === 'string' ? payload : 'Request failed' }, '*');
  };

  const handleMessageRef = useRef<(d: Record<string, unknown>) => void>(() => undefined);

  handleMessageRef.current = (d: Record<string, unknown>) => {
    if (!loadedRef.current) {
      pendingRef.current.push(d);
      return;
    }
    const id = String(d.id || '');
    const method = String(d.method || '');
    const params = (d.params || {}) as Record<string, unknown>;
    const s = useOS.getState();
    const ok = (value: unknown) => respond(id, true, value);
    const fail = (message: string) => respond(id, false, message);

    switch (method) {
      case 'storage.get': {
        const key = String(params.key || '').slice(0, 120);
        ok(Object.prototype.hasOwnProperty.call(storageRef.current, key) ? storageRef.current[key] : null);
        return;
      }
      case 'storage.set': {
        const key = String(params.key || '').slice(0, 120);
        if (!key) return fail('Missing key');
        const value = params.value ?? null;
        let encoded = '';
        try {
          encoded = JSON.stringify(value);
        } catch {
          return fail('Value is not serializable');
        }
        if (utf8Size(encoded) > 400_000) return fail('Stored value exceeds 400 KB');
        storageRef.current[key] = value;
        persistStorage();
        ok(true);
        return;
      }
      case 'storage.remove': {
        delete storageRef.current[String(params.key || '')];
        persistStorage();
        ok(true);
        return;
      }
      case 'notify': {
        void (async () => {
          const allowed = await requestPermission(appId, 'notifications', manifest.name, manifest.icon);
          if (!allowed) return ok(false);
          const opts = (params.opts || {}) as { sound?: boolean; tag?: string };
          notify({
            appId,
            title: String(params.title || manifest.name).slice(0, 120),
            body: String(params.body || '').slice(0, 400),
            sound: opts.sound !== false,
            tag: opts.tag,
          });
          ok(true);
        })();
        return;
      }
      case 'clipboard.write': {
        void (async () => {
          const allowed = await requestPermission(appId, 'clipboard', manifest.name, manifest.icon);
          if (!allowed) return ok(false);
          const text = String(params.text || '');
          try {
            await navigator.clipboard.writeText(text);
          } catch {
            const ta = document.createElement('textarea');
            ta.value = text;
            document.body.appendChild(ta);
            ta.select();
            try {
              document.execCommand('copy');
            } catch {
              /* ignore */
            }
            ta.remove();
          }
          ok(true);
        })();
        return;
      }
      case 'clipboard.read': {
        void (async () => {
          const allowed = await requestPermission(appId, 'clipboard', manifest.name, manifest.icon);
          if (!allowed) return ok(null);
          try {
            ok(await navigator.clipboard.readText());
          } catch {
            ok(null);
          }
        })();
        return;
      }
      case 'files.read': {
        const path = sanitizeRelative(docsBase, String(params.path || ''));
        if (!path) return fail('Invalid path');
        const f = vfs.get(path);
        ok(f && f.type === 'file' ? vfs.readText(path) : null);
        return;
      }
      case 'files.write': {
        const path = sanitizeRelative(docsBase, String(params.path || ''));
        if (!path) return fail('Invalid path');
        try {
          vfs.writeText(path, String(params.content ?? ''), 'text/plain');
          ok(true);
        } catch (err) {
          fail((err as Error).message);
        }
        return;
      }
      case 'files.list': {
        const rel = String(params.path || '').replace(/^\/+/, '');
        const dir = rel ? sanitizeRelative(docsBase, rel) : docsBase;
        if (!dir) return fail('Invalid path');
        ok(vfs.list(dir).map((e) => ({ name: e.name, path: e.path.slice(docsBase.length + 1), type: e.type, size: e.size })));
        return;
      }
      case 'files.remove': {
        const path = sanitizeRelative(docsBase, String(params.path || ''));
        if (!path) return fail('Invalid path');
        ok(vfs.remove(path));
        return;
      }
      case 'permissions.request': {
        void (async () => {
          const name = String(params.name || '') as PermissionName;
          if (!(name in PERMISSION_LABELS)) return ok(false);
          if (!manifest.permissions.includes(name)) return ok(false);
          ok(await requestPermission(appId, name, manifest.name, manifest.icon));
        })();
        return;
      }
      case 'permissions.status': {
        const name = String(params.name || '') as PermissionName;
        ok(s.permissions[appId]?.[name] || 'prompt');
        return;
      }
      case 'system.info': {
        const model = getModel(s.model);
        ok({
          appId,
          version: manifest.version,
          theme: resolveAppearance(s.settings.appearance),
          appearance: s.settings.appearance,
          model: model.name,
          modelId: model.id,
          osName: OS_VERSION,
          osVersion: PLATFORM_VERSION,
          platform: 'ios',
          simulator: true,
          locale: navigator.language || 'en-US',
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
          now: Date.now(),
          wifi: s.settings.wifi && !s.settings.airplane,
          online: s.online,
          battery: s.batteryLevel,
          charging: s.settings.charging,
          textSize: s.settings.textSize,
          reduceMotion: s.settings.reduceMotion,
        });
        return;
      }
      case 'close':
        ok(true);
        goHome();
        return;
      case 'setTitle':
        setTitle(String(params.title || manifest.name).slice(0, 60));
        ok(true);
        return;
      default:
        fail(`Unknown method: ${method}`);
    }
  };

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== iframeRef.current?.contentWindow) return;
      const d = e.data as Record<string, unknown> | null;
      if (!d || d.__nyx !== 1) return;
      if (d.event === 'nyx.ready') {
        const payload = (d.payload || {}) as { title?: string };
        if (payload.title) setTitle(String(payload.title).slice(0, 60));
        return;
      }
      if (d.method) handleMessageRef.current(d);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Push theme changes into the sandboxed app.
  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage({ __nyx: 1, event: 'theme', payload: theme }, '*');
  }, [theme]);

  useEffect(
    () => () => {
      if (storageTimer.current) {
        clearTimeout(storageTimer.current);
        try {
          if (loadedRef.current) vfs.writeText(storagePath, JSON.stringify(storageRef.current), 'application/json');
        } catch {
          /* ignore */
        }
      }
    },
    [storagePath],
  );

  return (
    <div className="pkg-runtime" data-app-id={appId} data-app-title={title}>
      <iframe
        ref={iframeRef}
        title={title}
        sandbox="allow-scripts"
        srcDoc={doc}
        style={{ width: '100%', height: '100%', border: 0, display: 'block', background: theme === 'dark' ? '#0d0d12' : '#f2f2f7' }}
      />
    </div>
  );
}
