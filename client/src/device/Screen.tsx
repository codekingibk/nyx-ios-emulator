import { APP_HOST_BG } from '../lib/appBg';
import { getModel } from '../lib/devices';
import { getWallpaper } from '../lib/wallpapers';
import { AppHost } from './AppHost';
import { AppSwitcher } from './AppSwitcher';
import { BootScreen, ConnectingScreen } from './BootScreen';
import { ControlCentre } from './ControlCentre';
import { HomeScreen } from './HomeScreen';
import { LockScreen } from './LockScreen';
import { NotificationCentre } from './NotificationCentre';
import { PermissionPrompt } from './PermissionPrompt';
import { Spotlight } from './Spotlight';
import { StatusBar } from './StatusBar';
import { BrightnessDim, HomeIndicator, ScreenOff, SheetLayer, Toasts } from './SystemOverlays';
import { useOS } from '../os/store';

export function Screen() {
  const model = useOS((s) => s.model);
  const locked = useOS((s) => s.locked);
  const booting = useOS((s) => s.booting);
  const bootCount = useOS((s) => s.bootCount);
  const screenOn = useOS((s) => s.screenOn);
  const poweredOff = useOS((s) => s.poweredOff);
  const currentApp = useOS((s) => s.currentApp);
  const switcherOpen = useOS((s) => s.switcherOpen);
  const ccOpen = useOS((s) => s.controlCentreOpen);
  const ncOpen = useOS((s) => s.notificationCentreOpen);
  const spotlightOpen = useOS((s) => s.spotlightOpen);
  const wallpaper = useOS((s) => s.settings.wallpaper);
  const m = getModel(model);
  const wp = getWallpaper(wallpaper);

  // Before the first boot (waiting on bootstrap), show the connecting state instead of the lock screen.
  const connecting = !booting && bootCount === 0 && !poweredOff;
  const showHome = !connecting && !locked && !booting && (switcherOpen || !currentApp);
  const showApp = !connecting && !locked && !booting && !!currentApp && !switcherOpen;
  const showLock = !connecting && locked && !booting;
  const blurred = showApp || switcherOpen || spotlightOpen || ccOpen || ncOpen;
  const cutoutVars = {
    '--status-h': m.cutout === 'island' ? '54px' : m.cutout === 'notch' ? '48px' : '24px',
    '--home-h': m.cutout === 'home' ? '8px' : '22px',
    '--screen-w': `${m.width}px`,
    '--screen-h': `${m.height}px`,
  } as React.CSSProperties;

  return (
    <div className="screen-root" data-cutout={m.cutout} style={cutoutVars}>
      <div className={`wallpaper ${blurred ? 'wallpaper-blurred' : ''}`} style={{ background: wp.css }} />
      {wp.light && <div className="wallpaper-tint-light" />}

      {showHome && !spotlightOpen && <HomeScreen />}
      {showApp && (
        <div className="app-host" data-app={currentApp} style={{ background: APP_HOST_BG[currentApp || ''] || 'var(--bg)' }}>
          <AppHost appId={currentApp!} />
        </div>
      )}
      {switcherOpen && <AppSwitcher />}
      {spotlightOpen && <Spotlight />}
      {ncOpen && <NotificationCentre />}
      {ccOpen && <ControlCentre />}
      {showLock && <LockScreen />}
      {booting && <BootScreen />}
      {connecting && <ConnectingScreen />}

      <StatusBar />
      <HomeIndicator />
      <SheetLayer />
      <PermissionPrompt />
      <Toasts />
      <BrightnessDim />
      {(!screenOn || poweredOff) && <ScreenOff />}
    </div>
  );
}
