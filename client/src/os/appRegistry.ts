import { lazy, type ComponentType, type LazyExoticComponent } from 'react';

export const APP_COMPONENTS: Record<string, LazyExoticComponent<ComponentType>> = {
  phone: lazy(() => import('../apps/Phone')),
  messages: lazy(() => import('../apps/Messages')),
  safari: lazy(() => import('../apps/Safari')),
  music: lazy(() => import('../apps/Music')),
  camera: lazy(() => import('../apps/Camera')),
  photos: lazy(() => import('../apps/Photos')),
  weather: lazy(() => import('../apps/Weather')),
  clock: lazy(() => import('../apps/Clock')),
  calendar: lazy(() => import('../apps/Calendar')),
  notes: lazy(() => import('../apps/Notes')),
  reminders: lazy(() => import('../apps/Reminders')),
  calculator: lazy(() => import('../apps/Calculator')),
  maps: lazy(() => import('../apps/Maps')),
  mail: lazy(() => import('../apps/Mail')),
  contacts: lazy(() => import('../apps/Contacts')),
  files: lazy(() => import('../apps/Files')),
  appstore: lazy(() => import('../apps/AppStore')),
  settings: lazy(() => import('../apps/Settings')),
};
