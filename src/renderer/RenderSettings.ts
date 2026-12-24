export interface RGB {
  r: number;
  g: number;
  b: number;
}

export interface RenderSettings {
  sun: { x: number; y: number }; // degrees  [0..360], [1..89]
  sunIntensity: number;
  sunColor: RGB;

  ambientIntensity: number;
  skyColor: RGB;
  groundColor: RGB;
  aoStrength: number;

  shadowNormalBias: number;
  shadowStrength: number;
  shadowHalfExtent: number;

  fogStart: number;
  fogEnd: number;

  freezeFrustum: boolean;
}

export function defaultRenderSettings(): RenderSettings {
  return {
    sun: { x: 45, y: 45 },
    sunIntensity: 1.1,
    sunColor: { r: 1.0, g: 1.0, b: 1.0 },

    ambientIntensity: 0.5,
    skyColor: { r: 0.5, g: 0.7, b: 1.0 },
    groundColor: { r: 0.2, g: 0.2, b: 0.2 },
    aoStrength: 1.0,

    shadowNormalBias: 0.02,
    shadowStrength: 1.0,
    shadowHalfExtent: 128.0,

    fogStart: 120.0,
    fogEnd: 280.0,

    freezeFrustum: false,
  };
}

export function getSunDir(settings: RenderSettings): [number, number, number] {
  const az = (settings.sun.x * Math.PI) / 180.0;
  const el = (settings.sun.y * Math.PI) / 180.0;
  const cosEl = Math.cos(el);

  return [Math.cos(az) * cosEl, Math.sin(el), Math.sin(az) * cosEl];
}

export const renderSettings: RenderSettings = defaultRenderSettings();
