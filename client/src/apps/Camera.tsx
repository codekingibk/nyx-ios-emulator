import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../render';
import { cx } from '../lib/util';
import { playTone } from '../os/AudioBus';
import { openApp, requestPermission } from '../os/os';
import { seedPhotoSvg } from '../os/seed';
import { useOS } from '../os/store';
import { vfs } from '../os/VFS';
import { AppRoot, useVfs } from './shared';

const DCIM = '/var/mobile/DCIM';

function cameraVolume(): number {
  const s = useOS.getState();
  return s.settings.silent ? 0 : s.settings.volume;
}

function friendlyMediaError(err: unknown): string {
  const name = (err as { name?: string })?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'The browser blocked camera access.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No usable camera was found on this device.';
  if (name === 'NotReadableError') return 'The camera is busy in another app.';
  return (err as Error)?.message || 'Camera unavailable.';
}

function nextPhotoPath(ext: string): string {
  let max = 1000;
  for (const e of vfs.list(DCIM)) {
    const m = /^IMG_(\d+)\./i.exec(e.name);
    if (m) max = Math.max(max, Number(m[1]));
  }
  let name = `IMG_${max + 1}.${ext}`;
  let n = 2;
  while (vfs.exists(`${DCIM}/${name}`)) {
    name = `IMG_${max + n}.${ext}`;
    n++;
  }
  return `${DCIM}/${name}`;
}

type FlashMode = 'off' | 'on' | 'auto';

export default function Camera() {
  const vfsState = useVfs();
  const [perm, setPerm] = useState<'pending' | 'granted' | 'denied'>('pending');
  const [camState, setCamState] = useState<'off' | 'starting' | 'live' | 'error'>('off');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [flash, setFlash] = useState<FlashMode>('off');
  const [flashTick, setFlashTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [lastShot, setLastShot] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopStream = useCallback(() => {
    const stream = streamRef.current;
    streamRef.current = null;
    if (stream) {
      for (const t of stream.getTracks()) {
        try {
          t.stop();
        } catch {
          /* ignore */
        }
      }
    }
    if (videoRef.current) {
      try {
        videoRef.current.srcObject = null;
      } catch {
        /* ignore */
      }
    }
  }, []);

  // Ask the OS kernel for camera permission once.
  useEffect(() => {
    let cancelled = false;
    void requestPermission('camera', 'camera', 'Camera', '').then((ok) => {
      if (!cancelled) setPerm(ok ? 'granted' : 'denied');
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Start / restart the browser camera stream when permission or facing changes.
  useEffect(() => {
    if (perm !== 'granted') {
      stopStream();
      setCamState('off');
      return undefined;
    }
    let cancelled = false;
    stopStream();
    setCamState('starting');
    setMediaError(null);
    const md = navigator.mediaDevices;
    if (!md || typeof md.getUserMedia !== 'function') {
      setCamState('error');
      setMediaError('This browser does not expose a camera API.');
      return undefined;
    }
    md.getUserMedia({ video: { facingMode: facing === 'user' ? 'user' : { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 1280 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          void video.play().catch(() => undefined);
        }
        setCamState('live');
      })
      .catch((err) => {
        if (cancelled) return;
        setCamState('error');
        setMediaError(friendlyMediaError(err));
      });
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [perm, facing, stopStream]);

  // Stop the camera when the app is closed or unmounted.
  useEffect(() => stopStream, [stopStream]);

  const latestThumb = (() => {
    if (lastShot) return lastShot;
    const images = vfs
      .list(DCIM)
      .filter((e) => e.type === 'file' && (e.mime || '').startsWith('image/'))
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return images.length ? vfs.dataUrl(images[0].path) : null;
  })();

  const capture = async () => {
    if (busy) return;
    setBusy(true);
    if (flash !== 'off') setFlashTick((t) => t + 1);
    playTone('shutter', cameraVolume());
    try {
      const video = videoRef.current;
      if (camState === 'live' && video && video.videoWidth > 0 && video.videoHeight > 0) {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(vw, vh));
        const w = Math.max(1, Math.round(vw * scale));
        const h = Math.max(1, Math.round(vh * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          if (facing === 'user') {
            ctx.translate(w, 0);
            ctx.scale(-1, 1);
          }
          ctx.drawImage(video, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
          const path = nextPhotoPath('jpg');
          vfs.writeBase64(path, dataUrl, 'image/jpeg');
          setLastShot(dataUrl);
          useOS.getState().pushToast(`Saved ${path.split('/').pop()} to Photos`, 'success');
          return;
        }
      }
      // Fallback: generate original procedural artwork instead of a camera frame.
      let max = 1000;
      for (const e of vfs.list(DCIM)) {
        const m = /^IMG_(\d+)\./i.exec(e.name);
        if (m) max = Math.max(max, Number(m[1]));
      }
      const svg = seedPhotoSvg((max - 1000 + 3) % 12);
      const path = nextPhotoPath('svg');
      vfs.writeText(path, svg, 'image/svg+xml');
      setLastShot(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      useOS.getState().pushToast(`Saved ${path.split('/').pop()} to Photos (virtual camera)`, 'success');
    } catch (err) {
      useOS.getState().pushToast((err as Error).message || 'Could not save photo', 'error');
    } finally {
      setBusy(false);
    }
  };

  const statusLabel = perm === 'pending' ? 'Requesting access…' : perm === 'denied' ? 'Permission denied' : camState === 'live' ? 'Camera live' : camState === 'starting' ? 'Starting camera…' : camState === 'error' ? 'Virtual camera' : 'Virtual camera';
  const showVideo = camState === 'live';

  return (
    <AppRoot bleed className="cam-root">
      <div className="cam-view">
        <video ref={videoRef} className={cx('cam-video', facing === 'user' && 'mirror')} autoPlay playsInline muted style={{ display: showVideo ? 'block' : 'none' }} data-testid="cam-video" />
        {!showVideo && (
          <div className="cam-virtual" data-testid="cam-virtual">
            <div className="cam-virtual-orb cam-orb-a" />
            <div className="cam-virtual-orb cam-orb-b" />
            <div className="cam-virtual-floor" />
            <div className="cam-virtual-sun" />
            <div className="cam-virtual-copy">
              <div className="cam-virtual-title">{perm === 'pending' ? 'Requesting camera access…' : camState === 'starting' ? 'Opening the camera…' : 'Virtual viewfinder'}</div>
              <div className="cam-virtual-sub">
                {perm === 'denied'
                  ? 'Camera access is off. Photos are captured as original procedural artwork instead.'
                  : camState === 'error'
                    ? `${mediaError || 'Camera unavailable.'} Using the virtual viewfinder.`
                    : 'Point at something — or just tap the shutter.'}
              </div>
            </div>
          </div>
        )}
        {showVideo && flash === 'on' && <div className="cam-torch" aria-hidden="true" />}
        {flashTick > 0 && <div key={flashTick} className="cam-flash" aria-hidden="true" />}

        <div className="cam-topbar">
          <span className="cam-status">
            <span className={cx('cam-dot', showVideo && 'live')} />
            {statusLabel}
          </span>
          <button type="button" className={cx('cam-top-btn', flash !== 'off' && 'active')} onClick={() => setFlash((f) => (f === 'off' ? 'on' : f === 'on' ? 'auto' : 'off'))} aria-label={`Flash ${flash}`}>
            <Icon name="flashlight" size={16} />
            <span>{flash === 'off' ? 'Off' : flash === 'on' ? 'On' : 'Auto'}</span>
          </button>
        </div>

        <div className="cam-mode-strip" aria-hidden="true">
          <span>VIDEO</span>
          <span className="active">PHOTO</span>
          <span>PORTRAIT</span>
        </div>

        <div className="cam-controls">
          <button type="button" className="cam-thumb" onClick={() => openApp('photos')} aria-label="Open Photos" data-testid="cam-thumb">
            {latestThumb ? <img src={latestThumb} alt="" /> : <Icon name="photos" size={20} />}
          </button>
          <button type="button" className="cam-shutter" onClick={() => void capture()} disabled={busy || perm === 'pending'} aria-label="Take photo" data-testid="cam-shutter">
            <span className={cx(busy && 'busy')} />
          </button>
          <button
            type="button"
            className="cam-flip"
            onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
            disabled={perm !== 'granted' || camState === 'error' || camState === 'starting'}
            aria-label="Flip camera"
            title={perm !== 'granted' || camState === 'error' ? 'Flip needs a live camera' : 'Flip camera'}
          >
            <Icon name="refresh" size={22} />
          </button>
        </div>
      </div>
    </AppRoot>
  );
}
