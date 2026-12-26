import { useEffect, useState, type ReactNode } from 'react';
import { getModel } from '../lib/devices';
import { clamp } from '../lib/util';
import { musicEngine } from '../os/musicEngine';
import { togglePowerButton } from '../os/os';
import { useOS } from '../os/store';
import { goHome, openSwitcher } from '../os/os';
import { useOS as useOsStore } from '../os/store';

const METAL = 4;

function useViewport() {
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);
  return size;
}

export function DeviceFrame({ children }: { children: ReactNode }) {
  const model = useOS((s) => s.model);
  const viewport = useViewport();
  const m = getModel(model);
  const chin = m.cutout === 'home' ? 62 : 0;
  const bezel = m.bezel;
  const outerW = m.width + 2 * (bezel + METAL);
  const outerH = m.height + chin + 2 * (bezel + METAL);
  const desktop = viewport.w >= 1024 && viewport.h >= 680;
  const availW = desktop ? viewport.w - 520 : viewport.w - 12;
  const availH = desktop ? viewport.h - 72 : viewport.h - 12;
  const scale = clamp(Math.min(availW / outerW, availH / outerH, desktop ? 1.02 : 1), 0.2, 1.1);

  const adjustVolume = (delta: number) => {
    const s = useOsStore.getState();
    s.patchSettings({ volume: clamp(Math.round((s.settings.volume + delta) * 100) / 100, 0, 1) });
    musicEngine.refreshVolume();
  };

  const onHomeButton = () => {
    const s = useOsStore.getState();
    if (s.locked) return;
    if (s.currentApp) goHome();
    else if (s.switcherOpen) goHome();
    else openSwitcher();
  };

  return (
    <div
      className="device-scaler"
      style={{ width: outerW * scale, height: outerH * scale }}
      data-testid="device-frame"
      data-model={m.id}
      data-scale={scale.toFixed(3)}
    >
      <div
        className="device-frame"
        data-cutout={m.cutout}
        style={{
          width: outerW,
          height: outerH,
          borderRadius: m.radius + bezel + METAL + (m.cutout === 'home' ? 12 : 4),
          padding: METAL,
          transform: `scale(${scale})`,
        }}
      >
        <div className="device-bezel" style={{ borderRadius: m.radius + bezel + (m.cutout === 'home' ? 8 : 0), padding: bezel }}>
          <div
            className="device-screen"
            style={{ width: m.width, height: m.height, borderRadius: m.cutout === 'home' ? 2 : m.radius }}
          >
            {children}
          </div>
          {m.cutout === 'home' && (
            <div className="se-chin" style={{ width: m.width, height: chin }}>
              <button type="button" className="se-home-btn" aria-label="Home button" onClick={onHomeButton}>
                <span />
              </button>
            </div>
          )}
        </div>

        {/* Physical buttons */}
        <button type="button" className="side-btn side-power" aria-label="Side button (power)" onClick={togglePowerButton} title="Side button: sleep / wake / power on" />
        <button type="button" className="side-btn side-volup" aria-label="Volume up" onClick={() => adjustVolume(0.1)} title="Volume up" />
        <button type="button" className="side-btn side-voldown" aria-label="Volume down" onClick={() => adjustVolume(-0.1)} title="Volume down" />
        {m.cutout !== 'home' && <button type="button" className="side-btn side-action" aria-label="Action button" onClick={() => useOsStore.getState().pushToast('Action Button: Camera quick launch', 'info')} title="Action button" />}
      </div>
    </div>
  );
}
