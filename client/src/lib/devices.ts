export interface DeviceModel {
  id: string;
  name: string;
  width: number;
  height: number;
  radius: number;
  /** island = Dynamic Island, notch = wide notch, home = classic home button */
  cutout: 'island' | 'notch' | 'home';
  year: number;
  chip: string;
  bezel: number;
}

export const DEVICE_MODELS: DeviceModel[] = [
  { id: 'iphone-16-pro-max', name: 'iPhone 16 Pro Max', width: 440, height: 956, radius: 56, cutout: 'island', year: 2024, chip: 'A18 Pro', bezel: 11 },
  { id: 'iphone-16-pro', name: 'iPhone 16 Pro', width: 402, height: 874, radius: 52, cutout: 'island', year: 2024, chip: 'A18 Pro', bezel: 10 },
  { id: 'iphone-16', name: 'iPhone 16', width: 393, height: 852, radius: 50, cutout: 'island', year: 2024, chip: 'A18', bezel: 10 },
  { id: 'iphone-14', name: 'iPhone 14', width: 390, height: 844, radius: 48, cutout: 'notch', year: 2022, chip: 'A15 Bionic', bezel: 11 },
  { id: 'iphone-13-mini', name: 'iPhone 13 mini', width: 375, height: 812, radius: 46, cutout: 'notch', year: 2021, chip: 'A15 Bionic', bezel: 9 },
  { id: 'iphone-se-3', name: 'iPhone SE (3rd gen)', width: 375, height: 667, radius: 22, cutout: 'home', year: 2022, chip: 'A15 Bionic', bezel: 12 },
];

export const DEFAULT_MODEL = 'iphone-16-pro';

export function getModel(id: string): DeviceModel {
  return DEVICE_MODELS.find((m) => m.id === id) || DEVICE_MODELS.find((m) => m.id === DEFAULT_MODEL)!;
}

export const OS_VERSION = 'NyxOS 1.0';
export const PLATFORM_VERSION = '18.2';
