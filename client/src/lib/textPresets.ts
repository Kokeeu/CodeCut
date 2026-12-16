export interface TextPreset {
  id: string;
  label: string;
  text: string;
  x: number;
  y: number;
  size: number;
  font: string;
  fontWeight?: number;
  color: string;
  align: 'left' | 'center' | 'right';
  maxWidth?: number;
  autoFit?: boolean;
  uppercase?: boolean;
  letterSpacing?: number;
  bgEnabled?: boolean;
  bgColor?: string;
  bgPaddingX?: number;
  bgPaddingY?: number;
  bgRadius?: number;
  bgOpacity?: number;
  bgAccentBar?: boolean;
  bgAccentColor?: string;
  badgeStyle?: string;
  gradientEnabled?: boolean;
  gradientColor?: string;
  strokeEnabled?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  karaokeColor?: string;
  karaokeBgEnabled?: boolean;
  karaokeBgColor?: string;
  animation?: { type: string; duration: number };
  outAnimation?: { type: string; duration: number };
}

export interface TextStyleChip {
  id: string;
  label: string;
  previewColor: string;
  previewBg: string;
  patch: Record<string, unknown>;
}

export const TEXT_PRESETS: TextPreset[] = [
  {
    id: 'title',
    label: 'Título impacto',
    text: 'TÍTULO PRINCIPAL',
    x: 540,
    y: 930,
    size: 86,
    font: 'anton',
    color: '#ffffff',
    align: 'center',
    maxWidth: 920,
    autoFit: true,
    strokeEnabled: true,
    strokeColor: '#060b15',
    strokeWidth: 4,
    shadowEnabled: true,
    shadowColor: '#060b15',
    shadowBlur: 14,
    shadowOffsetY: 5,
    animation: { type: 'zoom-out', duration: 0.4 },
    outAnimation: { type: 'fade-out', duration: 0.2 },
  },
  {
    id: 'subtitle',
    label: 'Subtítulo limpio',
    text: 'Subtítulo de apoyo',
    x: 540,
    y: 1078,
    size: 46,
    font: 'spacegrotesk',
    fontWeight: 600,
    color: '#e2e8f0',
    align: 'center',
    maxWidth: 900,
    autoFit: true,
    shadowEnabled: true,
    shadowColor: '#060b15',
    shadowBlur: 12,
    shadowOffsetY: 3,
    animation: { type: 'slide-up', duration: 0.35 },
    outAnimation: { type: 'fade-out', duration: 0.2 },
  },
  {
    id: 'badge',
    label: 'Pill / Etiqueta',
    text: 'NUEVO',
    x: 540,
    y: 136,
    size: 28,
    font: 'spacegrotesk',
    color: '#ffffff',
    align: 'center',
    uppercase: true,
    letterSpacing: 3,
    bgEnabled: true,
    bgColor: '#ff2d78',
    bgPaddingX: 22,
    bgPaddingY: 8,
    bgRadius: 999,
    bgOpacity: 0.96,
    badgeStyle: 'auto',
    animation: { type: 'pop', duration: 0.35 },
    outAnimation: { type: 'fade-out', duration: 0.2 },
  },
  {
    id: 'rank',
    label: 'Número de Top',
    text: '#01',
    x: 540,
    y: 218,
    size: 112,
    font: 'anton',
    color: '#fbbf24',
    align: 'center',
    gradientEnabled: true,
    gradientColor: '#fde68a',
    strokeEnabled: true,
    strokeColor: '#060b15',
    strokeWidth: 4,
    shadowEnabled: true,
    shadowColor: '#060b15',
    shadowBlur: 14,
    shadowOffsetY: 5,
    animation: { type: 'pop', duration: 0.42 },
  },
  {
    id: 'lyrics',
    label: 'Karaoke viral',
    text: 'Escribe aquí tu verso favorito',
    x: 540,
    y: 1180,
    size: 54,
    font: 'rubik',
    fontWeight: 800,
    color: '#ffffff',
    align: 'center',
    maxWidth: 920,
    strokeEnabled: true,
    strokeColor: '#060b15',
    strokeWidth: 4,
    karaokeColor: '#22d3ee',
    karaokeBgEnabled: true,
    karaokeBgColor: '#0ea5e9',
    animation: { type: 'karaoke', duration: 2.2 },
  },
  {
    id: 'cta',
    label: 'Tarjeta editorial',
    text: '¿Cuál es tu #1? Comenta abajo',
    x: 72,
    y: 1245,
    size: 34,
    font: 'spacegrotesk',
    color: '#e2e8f0',
    align: 'left',
    maxWidth: 876,
    bgEnabled: true,
    bgColor: '#060b15',
    bgPaddingX: 22,
    bgPaddingY: 12,
    bgRadius: 10,
    bgOpacity: 0.86,
    bgAccentBar: true,
    bgAccentColor: '#22d3ee',
    badgeStyle: 'classic',
    animation: { type: 'slide-up', duration: 0.38 },
    outAnimation: { type: 'fade-out', duration: 0.2 },
  },
];

export const TEXT_STYLE_CHIPS: TextStyleChip[] = [
  {
    id: 'impact',
    label: 'Impacto',
    previewColor: '#ffffff',
    previewBg: '#0a1323',
    patch: {
      font: 'anton',
      fontWeight: 700,
      color: '#ffffff',
      gradientEnabled: false,
      bgEnabled: false,
      bgBorderWidth: 0,
      bgAccentBar: false,
      strokeEnabled: true,
      strokeColor: '#060b15',
      strokeWidth: 4,
      shadowEnabled: true,
      shadowColor: '#060b15',
      shadowBlur: 14,
      shadowOffsetX: 0,
      shadowOffsetY: 5,
      uppercase: true,
      letterSpacing: 1,
    },
  },
  {
    id: 'pill-accent',
    label: 'Pill acento',
    previewColor: '#060b15',
    previewBg: '#22d3ee',
    patch: {
      font: 'spacegrotesk',
      fontWeight: 700,
      color: '#060b15',
      gradientEnabled: false,
      bgEnabled: true,
      bgColor: '#22d3ee',
      bgOpacity: 0.96,
      bgPaddingX: 22,
      bgPaddingY: 8,
      bgRadius: 999,
      bgBorderWidth: 0,
      bgAccentBar: false,
      badgeStyle: 'auto',
      strokeEnabled: false,
      shadowEnabled: false,
      uppercase: true,
      letterSpacing: 2.5,
    },
  },
  {
    id: 'pill-card',
    label: 'Tarjeta',
    previewColor: '#e2e8f0',
    previewBg: '#0b1426',
    patch: {
      font: 'spacegrotesk',
      fontWeight: 600,
      color: '#e2e8f0',
      gradientEnabled: false,
      bgEnabled: true,
      bgColor: '#060b15',
      bgOpacity: 0.86,
      bgPaddingX: 22,
      bgPaddingY: 12,
      bgRadius: 10,
      bgBorderWidth: 1,
      bgBorderColor: '#22d3ee',
      bgAccentBar: true,
      bgAccentColor: '#22d3ee',
      badgeStyle: 'classic',
      strokeEnabled: false,
      shadowEnabled: false,
      uppercase: false,
      letterSpacing: 0.5,
    },
  },
  {
    id: 'neon-glow',
    label: 'Glow neón',
    previewColor: '#22d3ee',
    previewBg: '#050a1c',
    patch: {
      font: 'orbitron',
      fontWeight: 700,
      color: '#ffffff',
      gradientEnabled: true,
      gradientColor: '#22d3ee',
      bgEnabled: false,
      bgBorderWidth: 0,
      bgAccentBar: false,
      strokeEnabled: true,
      strokeColor: '#050a1c',
      strokeWidth: 2,
      shadowEnabled: true,
      shadowColor: '#22d3ee',
      shadowBlur: 22,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      uppercase: true,
      letterSpacing: 2,
    },
  },
  {
    id: 'editorial',
    label: 'Editorial',
    previewColor: '#fff7f8',
    previewBg: '#181018',
    patch: {
      font: 'playfair',
      fontWeight: 700,
      color: '#ffffff',
      gradientEnabled: false,
      bgEnabled: false,
      bgBorderWidth: 0,
      bgAccentBar: false,
      strokeEnabled: false,
      shadowEnabled: true,
      shadowColor: '#000000',
      shadowBlur: 18,
      shadowOffsetX: 0,
      shadowOffsetY: 4,
      uppercase: false,
      letterSpacing: 0,
    },
  },
  {
    id: 'manga',
    label: 'Manga',
    previewColor: '#ffffff',
    previewBg: '#ff1e42',
    patch: {
      font: 'bangers',
      fontWeight: 700,
      color: '#ffffff',
      gradientEnabled: false,
      bgEnabled: false,
      bgBorderWidth: 0,
      bgAccentBar: false,
      strokeEnabled: true,
      strokeColor: '#0a0a0a',
      strokeWidth: 4,
      shadowEnabled: true,
      shadowColor: '#ff1e42',
      shadowBlur: 0,
      shadowOffsetX: 5,
      shadowOffsetY: 5,
      uppercase: true,
      letterSpacing: 2,
    },
  },
];
