/** Background painted behind the status bar for each built-in app (the app's own chrome colour). */
export const APP_HOST_BG: Record<string, string> = {
  phone: 'var(--bg)',
  messages: 'var(--bg)',
  safari: 'var(--bg)',
  music: 'var(--bg)',
  camera: '#000',
  photos: 'var(--bg)',
  weather: 'linear-gradient(180deg, #1a4f8f 0%, #2d6db5 55%, #4b8bc9 100%)',
  clock: 'var(--bg)',
  calendar: 'var(--bg)',
  notes: 'var(--bg)',
  reminders: 'var(--bg)',
  calculator: 'var(--bg)',
  maps: '#e9e5dc',
  mail: 'var(--bg)',
  contacts: 'var(--bg)',
  files: 'var(--bg)',
  appstore: 'var(--bg)',
  settings: 'var(--bg)',
};

/** Apps whose status bar sits on a dark chrome and needs white glyphs. */
export const LIGHT_STATUS_APPS = new Set(['camera', 'weather']);
