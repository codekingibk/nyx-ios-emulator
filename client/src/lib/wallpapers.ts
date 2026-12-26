export interface WallpaperDef {
  id: string;
  name: string;
  /** Full CSS background value (gradient based, no network requests). */
  css: string;
  light: boolean;
  tint: string;
}

export const WALLPAPERS: WallpaperDef[] = [
  {
    id: 'midnight',
    name: 'Midnight',
    light: false,
    tint: '#b3a8ff',
    css: 'radial-gradient(120% 90% at 20% 0%, #3b2f9e 0%, transparent 55%), radial-gradient(110% 80% at 95% 25%, #0a5bd6 0%, transparent 50%), radial-gradient(120% 100% at 50% 110%, #160b38 0%, transparent 60%), linear-gradient(180deg, #0a0a18 0%, #0d0b1f 50%, #05050b 100%)',
  },
  {
    id: 'dusk',
    name: 'Dusk',
    light: false,
    tint: '#ffb38a',
    css: 'radial-gradient(100% 70% at 50% 0%, #ff7a59 0%, transparent 55%), radial-gradient(100% 80% at 90% 60%, #b83280 0%, transparent 55%), radial-gradient(120% 90% at 10% 90%, #2b1055 0%, transparent 60%), linear-gradient(180deg, #2a1140 0%, #160a2b 60%, #07040f 100%)',
  },
  {
    id: 'aurora',
    name: 'Aurora',
    light: false,
    tint: '#8ff5d2',
    css: 'radial-gradient(90% 60% at 15% 20%, #00b894 0%, transparent 55%), radial-gradient(80% 60% at 85% 15%, #6c5ce7 0%, transparent 55%), radial-gradient(100% 70% at 60% 100%, #0984e3 0%, transparent 60%), linear-gradient(180deg, #05131c 0%, #060b17 100%)',
  },
  {
    id: 'ember',
    name: 'Ember',
    light: false,
    tint: '#ffb070',
    css: 'radial-gradient(100% 75% at 70% 15%, #ff9f0a 0%, transparent 50%), radial-gradient(90% 70% at 15% 50%, #ff375f 0%, transparent 55%), linear-gradient(180deg, #1b0a12 0%, #2b0f10 55%, #08060a 100%)',
  },
  {
    id: 'graphite',
    name: 'Graphite',
    light: false,
    tint: '#e5e5ea',
    css: 'radial-gradient(120% 80% at 30% 10%, #3a3a3c 0%, transparent 60%), linear-gradient(180deg, #1c1c1e 0%, #0c0c0e 100%)',
  },
  {
    id: 'daylight',
    name: 'Daylight',
    light: true,
    tint: '#3a6df0',
    css: 'radial-gradient(110% 80% at 10% 0%, #7fd8ff 0%, transparent 55%), radial-gradient(100% 80% at 95% 20%, #b9a7ff 0%, transparent 55%), linear-gradient(180deg, #0f7bd8 0%, #4aa8f0 45%, #f6d9c9 100%)',
  },
  {
    id: 'sage',
    name: 'Sage',
    light: true,
    tint: '#3d7a5a',
    css: 'radial-gradient(100% 80% at 20% 10%, #d8f3dc 0%, transparent 55%), radial-gradient(100% 80% at 90% 80%, #95d5b2 0%, transparent 55%), linear-gradient(180deg, #74c69d 0%, #b7e4c7 50%, #e9f5db 100%)',
  },
  {
    id: 'sand',
    name: 'Sand',
    light: true,
    tint: '#7a4a1e',
    css: 'radial-gradient(100% 80% at 80% 0%, #ffe8cc 0%, transparent 55%), radial-gradient(100% 90% at 10% 100%, #e8b98a 0%, transparent 55%), linear-gradient(180deg, #f6d2a8 0%, #e9c49b 50%, #c98f5e 100%)',
  },
];

export function getWallpaper(id: string): WallpaperDef {
  return WALLPAPERS.find((w) => w.id === id) || WALLPAPERS[0];
}
