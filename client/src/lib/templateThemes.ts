import { hydrateOrMigrateJsonPref, writeAppPref } from './prefsStorage.ts';

export const DEFAULT_THEME_ID = 'default';
const CUSTOM_THEMES_STORAGE_KEY = 'codecut-custom-themes-v1';

let cachedCustomThemes: ActiveTemplateTheme[] = [];
const customThemesListeners = new Set<() => void>();

function notifyCustomThemesListeners(): void {
  customThemesListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // ignore
    }
  });
}

export type ThemeBadgeStyle = 'editorial' | 'doodle' | 'manga' | 'cyber';
export type ThemeHeroStyle = 'glow' | 'stroke' | 'soft-shadow' | 'hard-shadow';
export type ThemeCjkStyle = 'sans' | 'serif';

export interface ThemeFonts {
  display?: string;
  heading?: string;
  body?: string;
  script?: string;
  mono?: string;
  badge?: string | null;
  badgeSubtitle?: string | null;
  cjk?: ThemeCjkStyle;
}

export interface ActiveThemeFonts {
  display: string;
  heading: string;
  body: string;
  script: string;
  mono: string;
  badge: string | null;
  badgeSubtitle: string | null;
  cjk: ThemeCjkStyle;
}

export interface ThemeColors {
  primary: string;
  secondary: string;
  accent: string;
  accentInk: string;
  muted: string;
  surface: string;
  stroke: string;
  border?: string;
  glow?: string;
  progressBar?: string;
  frameBorder?: string;
}

export interface ThemeStyle {
  heroStyle?: ThemeHeroStyle;
  badgeStyle?: ThemeBadgeStyle;
  badgeRadius?: number;
  badgeBorderWidth?: number;
  kickerSpacing?: number;
  kickerUppercase?: boolean;
  lightSurface?: boolean;
}

export interface ThemeRankingColors {
  cardBg: string;
  totalBg: string;
  totalBorder: string;
  totalGlow: string;
}

export interface DefaultTemplateTheme {
  id: string;
  name: string;
  description: string;
  swatches: string[];
  isDefault: true;
  isCustom?: false;
  blur?: number;
  fonts: ThemeFonts;
  colors?: undefined;
  style?: ThemeStyle;
  ranking?: undefined;
}

export interface ActiveTemplateTheme {
  id: string;
  name: string;
  description: string;
  swatches: string[];
  isDefault?: false;
  isCustom?: boolean;
  blur?: number;
  fonts: ActiveThemeFonts;
  colors: ThemeColors;
  style?: ThemeStyle;
  ranking?: ThemeRankingColors;
}

export type TemplateTheme = DefaultTemplateTheme | ActiveTemplateTheme;

export interface CreateCustomThemeInput {
  name?: string;
  accent?: string;
  mode?: 'dark' | 'light' | string;
  displayFont?: string;
  badgeStyle?: string | null;
}

export interface ThemeTextLike {
  text?: string;
  themeRole?: string;
  collaborativeField?: string;
  dataKey?: string;
  phase?: string;
  font?: string;
  size?: number;
  color?: string;
  bgEnabled?: boolean;
  bgColor?: string;
  bgRadius?: number;
  bgBorderWidth?: number;
  bgBorderColor?: string;
  badgeStyle?: string | null;
  strokeEnabled?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  shadowEnabled?: boolean;
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  letterSpacing?: number;
  uppercase?: boolean;
  karaokeColor?: string | null;
  karaokeBgEnabled?: boolean;
  karaokeBgColor?: string | null;
  animation?: { type?: string; duration?: number } | null;
  [key: string]: unknown;
}

export interface ThemeTemplateLike {
  id?: string;
  font?: string;
  color?: string;
  blur?: number;
  progressBarColor?: string | null;
  frameBorderColor?: string | null;
  texts?: ThemeTextLike[];
  [key: string]: unknown;
}

export interface ThemeDocumentLike {
  meta?: {
    templateId?: string | null;
    themeId?: string | null;
    blur?: number;
    blurEnabled?: boolean;
    progressBarColor?: string | null;
    frameBorderColor?: string | null;
    [key: string]: unknown;
  };
  clips?: Array<{
    templatePhase?: string;
    texts?: ThemeTextLike[];
    [key: string]: unknown;
  }>;
}

export const TEMPLATE_THEMES: TemplateTheme[] = [
  {
    id: DEFAULT_THEME_ID,
    name: 'Original',
    description: 'Paleta propia de cada plantilla',
    swatches: ['#1688ff', '#22d3ee', '#ff2d78'],
    isDefault: true,
    fonts: {
      badge: null,
      badgeSubtitle: 'jetbrainsmono',
      cjk: 'sans',
    },
    style: {
      badgeStyle: 'doodle',
    },
  },
  {
    id: 'neon-cyber',
    name: 'Neón Cyber',
    description: 'Cian eléctrico, fucsia y brillo neón futurista',
    swatches: ['#22d3ee', '#ff2d78', '#050a1c'],
    blur: 35,
    fonts: {
      display: 'orbitron',
      heading: 'spacegrotesk',
      body: 'poppins',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'orbitron',
      badgeSubtitle: 'jetbrainsmono',
      cjk: 'sans',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#ff2d78',
      accent: '#22d3ee',
      accentInk: '#050a1c',
      muted: '#cbd5e1',
      surface: '#050a1c',
      stroke: '#050a1c',
      border: '#22d3ee',
      glow: '#22d3ee',
      progressBar: '#22d3ee',
      frameBorder: '#22d3ee',
    },
    style: {
      heroStyle: 'glow',
      badgeStyle: 'cyber',
      badgeRadius: 10,
      badgeBorderWidth: 1.5,
      kickerSpacing: 2.5,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(5, 10, 28, 0.90)',
      totalBg: 'rgba(6, 13, 27, 0.96)',
      totalBorder: '#22d3ee',
      totalGlow: 'rgba(34, 211, 238, 0.5)',
    },
  },
  {
    id: 'gold-podium',
    name: 'Dorado Podio',
    description: 'Oro cálido y negro carbón de alto contraste',
    swatches: ['#fbbf24', '#fde68a', '#0c0a09'],
    blur: 35,
    fonts: {
      display: 'cinzel',
      heading: 'oswald',
      body: 'montserrat',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'cinzel',
      badgeSubtitle: 'oswald',
      cjk: 'serif',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#fbbf24',
      accent: '#fbbf24',
      accentInk: '#0c0a09',
      muted: '#e5e7eb',
      surface: '#0c0a09',
      stroke: '#0c0a09',
      border: '#fbbf24',
      glow: '#fbbf24',
      progressBar: '#fbbf24',
      frameBorder: '#fbbf24',
    },
    style: {
      heroStyle: 'stroke',
      badgeStyle: 'manga',
      badgeRadius: 8,
      badgeBorderWidth: 1.5,
      kickerSpacing: 3,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(12, 10, 9, 0.92)',
      totalBg: 'rgba(12, 10, 9, 0.96)',
      totalBorder: '#fbbf24',
      totalGlow: 'rgba(251, 191, 36, 0.45)',
    },
  },
  {
    id: 'anime-pop',
    name: 'Anime Pop',
    description: 'Fucsia vibrante y amarillo eléctrico',
    swatches: ['#ff2d78', '#fbbf24', '#0b1020'],
    blur: 35,
    fonts: {
      display: 'bebasneue',
      heading: 'montserrat',
      body: 'rubik',
      script: 'permanentmarker',
      mono: 'jetbrainsmono',
      badge: 'rubik',
      badgeSubtitle: 'poppins',
      cjk: 'sans',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#fbbf24',
      accent: '#ff2d78',
      accentInk: '#ffffff',
      muted: '#e2e8f0',
      surface: '#0b1020',
      stroke: '#0b1020',
      border: '#ff2d78',
      glow: '#ff2d78',
      progressBar: '#ff2d78',
      frameBorder: '#ff2d78',
    },
    style: {
      heroStyle: 'stroke',
      badgeStyle: 'doodle',
      badgeRadius: 10,
      badgeBorderWidth: 0,
      kickerSpacing: 2,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(11, 16, 32, 0.92)',
      totalBg: 'rgba(11, 16, 32, 0.96)',
      totalBorder: '#ff2d78',
      totalGlow: 'rgba(255, 45, 120, 0.48)',
    },
  },
  {
    id: 'manga-ink',
    name: 'Manga / Tinta',
    description: 'Blanco puro, rojo carmesí y sombra dura estilo shonen',
    swatches: ['#ff1e42', '#ffffff', '#0a0a0a'],
    blur: 30,
    fonts: {
      display: 'bangers',
      heading: 'oswald',
      body: 'rubik',
      script: 'permanentmarker',
      mono: 'jetbrainsmono',
      badge: 'bangers',
      badgeSubtitle: 'oswald',
      cjk: 'sans',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#ff1e42',
      accent: '#ff1e42',
      accentInk: '#ffffff',
      muted: '#f4f4f5',
      surface: '#0a0a0a',
      stroke: '#0a0a0a',
      border: '#ffffff',
      glow: '#ff1e42',
      progressBar: '#ff1e42',
      frameBorder: '#ffffff',
    },
    style: {
      heroStyle: 'hard-shadow',
      badgeStyle: 'manga',
      badgeRadius: 2,
      badgeBorderWidth: 2,
      kickerSpacing: 2.5,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(10, 10, 10, 0.95)',
      totalBg: 'rgba(10, 10, 10, 0.98)',
      totalBorder: '#ff1e42',
      totalGlow: 'rgba(255, 30, 66, 0.5)',
    },
  },
  {
    id: 'sunset-vapor',
    name: 'Atardecer',
    description: 'Naranja, coral y dorado cálido sobre violeta nocturno',
    swatches: ['#ff6b35', '#fbbf24', '#1a0b24'],
    blur: 35,
    fonts: {
      display: 'syne',
      heading: 'montserrat',
      body: 'poppins',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'syne',
      badgeSubtitle: 'jetbrainsmono',
      cjk: 'sans',
    },
    colors: {
      primary: '#fff7ed',
      secondary: '#fbbf24',
      accent: '#ff6b35',
      accentInk: '#1a0b24',
      muted: '#fed7aa',
      surface: '#1a0b24',
      stroke: '#1a0b24',
      border: '#ff6b35',
      glow: '#ff6b35',
      progressBar: '#ff6b35',
      frameBorder: '#fbbf24',
    },
    style: {
      heroStyle: 'glow',
      badgeStyle: 'cyber',
      badgeRadius: 12,
      badgeBorderWidth: 1.5,
      kickerSpacing: 2,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(26, 11, 36, 0.92)',
      totalBg: 'rgba(26, 11, 36, 0.96)',
      totalBorder: '#ff6b35',
      totalGlow: 'rgba(255, 107, 53, 0.45)',
    },
  },
  {
    id: 'synth-lofi',
    name: 'Violeta Synth',
    description: 'Púrpura eléctrico y rosa neón para lo-fi y AMVs',
    swatches: ['#a855f7', '#f472b6', '#0f0720'],
    blur: 40,
    fonts: {
      display: 'orbitron',
      heading: 'spacegrotesk',
      body: 'poppins',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'spacegrotesk',
      badgeSubtitle: 'poppins',
      cjk: 'sans',
    },
    colors: {
      primary: '#faf5ff',
      secondary: '#f472b6',
      accent: '#a855f7',
      accentInk: '#ffffff',
      muted: '#e9d5ff',
      surface: '#0f0720',
      stroke: '#0f0720',
      border: '#a855f7',
      glow: '#a855f7',
      progressBar: '#f472b6',
      frameBorder: '#a855f7',
    },
    style: {
      heroStyle: 'glow',
      badgeStyle: 'doodle',
      badgeRadius: 10,
      badgeBorderWidth: 1.5,
      kickerSpacing: 2.5,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(15, 7, 32, 0.92)',
      totalBg: 'rgba(15, 7, 32, 0.96)',
      totalBorder: '#a855f7',
      totalGlow: 'rgba(168, 85, 247, 0.5)',
    },
  },
  {
    id: 'emerald-indie',
    name: 'Menta Indie',
    description: 'Verde menta editorial y tipografía limpia',
    swatches: ['#34d399', '#6ee7b7', '#071318'],
    blur: 35,
    fonts: {
      display: 'syne',
      heading: 'spacegrotesk',
      body: 'poppins',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'syne',
      badgeSubtitle: 'spacegrotesk',
      cjk: 'sans',
    },
    colors: {
      primary: '#f8fafc',
      secondary: '#34d399',
      accent: '#34d399',
      accentInk: '#05140f',
      muted: '#cbd5e1',
      surface: '#071318',
      stroke: '#071318',
      border: '#34d399',
      glow: '#34d399',
      progressBar: '#34d399',
      frameBorder: '#34d399',
    },
    style: {
      heroStyle: 'soft-shadow',
      badgeStyle: 'doodle',
      badgeRadius: 999,
      badgeBorderWidth: 1,
      kickerSpacing: 2,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(7, 19, 24, 0.92)',
      totalBg: 'rgba(7, 19, 24, 0.96)',
      totalBorder: '#34d399',
      totalGlow: 'rgba(52, 211, 153, 0.45)',
    },
  },
  {
    id: 'crimson-cinema',
    name: 'Cinema Coral',
    description: 'Coral suave, serif editorial y sombra cinematográfica',
    swatches: ['#fb7185', '#fda4af', '#0b080c'],
    blur: 45,
    fonts: {
      display: 'playfair',
      heading: 'oswald',
      body: 'montserrat',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'playfair',
      badgeSubtitle: 'jetbrainsmono',
      cjk: 'serif',
    },
    colors: {
      primary: '#fff7f8',
      secondary: '#fb7185',
      accent: '#fb7185',
      accentInk: '#0b080c',
      muted: '#e7e5e4',
      surface: '#0b080c',
      stroke: '#0b080c',
      border: '#fb7185',
      glow: '#fb7185',
      progressBar: '#fb7185',
      frameBorder: '#fb7185',
    },
    style: {
      heroStyle: 'soft-shadow',
      badgeStyle: 'editorial',
      badgeRadius: 6,
      badgeBorderWidth: 1,
      kickerSpacing: 3.5,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(11, 8, 12, 0.92)',
      totalBg: 'rgba(11, 8, 12, 0.96)',
      totalBorder: '#fb7185',
      totalGlow: 'rgba(251, 113, 133, 0.45)',
    },
  },
  {
    id: 'paper-light',
    name: 'Editorial Claro',
    description: 'Pastillas crema marfil con tinta oscura estilo revista',
    swatches: ['#faf7f2', '#dc2626', '#111827'],
    blur: 40,
    fonts: {
      display: 'playfair',
      heading: 'montserrat',
      body: 'inter',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'playfair',
      badgeSubtitle: 'jetbrainsmono',
      cjk: 'serif',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#fca5a5',
      accent: '#dc2626',
      accentInk: '#ffffff',
      muted: '#111827',
      surface: '#faf7f2',
      stroke: '#111827',
      border: '#dc2626',
      glow: '#000000',
      progressBar: '#dc2626',
      frameBorder: '#faf7f2',
    },
    style: {
      heroStyle: 'soft-shadow',
      badgeStyle: 'editorial',
      badgeRadius: 4,
      badgeBorderWidth: 1.5,
      kickerSpacing: 3,
      kickerUppercase: true,
      lightSurface: true,
    },
    ranking: {
      cardBg: 'rgba(250, 247, 242, 0.94)',
      totalBg: 'rgba(17, 24, 39, 0.96)',
      totalBorder: '#dc2626',
      totalGlow: 'rgba(220, 38, 38, 0.4)',
    },
  },
  {
    id: 'epic-fire',
    name: 'Fuego Épico',
    description: 'Rojo y ámbar de alto impacto para tops y batallas',
    swatches: ['#f97316', '#ef4444', '#140808'],
    blur: 35,
    fonts: {
      display: 'anton',
      heading: 'oswald',
      body: 'rubik',
      script: 'permanentmarker',
      mono: 'jetbrainsmono',
      badge: 'anton',
      badgeSubtitle: 'oswald',
      cjk: 'sans',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#fde047',
      accent: '#f97316',
      accentInk: '#140808',
      muted: '#fed7aa',
      surface: '#140808',
      stroke: '#140808',
      border: '#f97316',
      glow: '#ef4444',
      progressBar: '#f97316',
      frameBorder: '#f97316',
    },
    style: {
      heroStyle: 'hard-shadow',
      badgeStyle: 'manga',
      badgeRadius: 6,
      badgeBorderWidth: 1.5,
      kickerSpacing: 2,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(20, 8, 8, 0.92)',
      totalBg: 'rgba(20, 8, 8, 0.96)',
      totalBorder: '#f97316',
      totalGlow: 'rgba(249, 115, 22, 0.5)',
    },
  },
  {
    id: 'pastel-soft',
    name: 'Cielo Pastel',
    description: 'Azul cielo, rosa suave y píldoras redondeadas aesthetic',
    swatches: ['#38bdf8', '#f472b6', '#fdf2f8'],
    blur: 40,
    fonts: {
      display: 'rubik',
      heading: 'poppins',
      body: 'poppins',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'poppins',
      badgeSubtitle: 'rubik',
      cjk: 'sans',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#fbcfe8',
      accent: '#38bdf8',
      accentInk: '#0c192c',
      muted: '#1e293b',
      surface: '#fdf2f8',
      stroke: '#0f172a',
      border: '#f472b6',
      glow: '#38bdf8',
      progressBar: '#38bdf8',
      frameBorder: '#f472b6',
    },
    style: {
      heroStyle: 'soft-shadow',
      badgeStyle: 'doodle',
      badgeRadius: 999,
      badgeBorderWidth: 1.5,
      kickerSpacing: 1.5,
      kickerUppercase: true,
      lightSurface: true,
    },
    ranking: {
      cardBg: 'rgba(15, 23, 42, 0.88)',
      totalBg: 'rgba(15, 23, 42, 0.95)',
      totalBorder: '#38bdf8',
      totalGlow: 'rgba(56, 189, 248, 0.45)',
    },
  },
  {
    id: 'arctic-ice',
    name: 'Hielo Ártico',
    description: 'Blancos azulados, precisión técnica y azul glaciar',
    swatches: ['#38bdf8', '#e0f2fe', '#082f49'],
    blur: 35,
    fonts: {
      display: 'spacegrotesk',
      heading: 'spacegrotesk',
      body: 'inter',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'spacegrotesk',
      badgeSubtitle: 'jetbrainsmono',
      cjk: 'sans',
    },
    colors: {
      primary: '#f0f9ff',
      secondary: '#7dd3fc',
      accent: '#38bdf8',
      accentInk: '#082f49',
      muted: '#bae6fd',
      surface: '#082f49',
      stroke: '#082f49',
      border: '#7dd3fc',
      glow: '#38bdf8',
      progressBar: '#38bdf8',
      frameBorder: '#7dd3fc',
    },
    style: {
      heroStyle: 'soft-shadow',
      badgeStyle: 'editorial',
      badgeRadius: 8,
      badgeBorderWidth: 1,
      kickerSpacing: 2.5,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(8, 47, 73, 0.92)',
      totalBg: 'rgba(8, 47, 73, 0.96)',
      totalBorder: '#38bdf8',
      totalGlow: 'rgba(56, 189, 248, 0.45)',
    },
  },
  {
    id: 'mono-editorial',
    name: 'Editorial B/N',
    description: 'Monocromático minimalista de alto contraste',
    swatches: ['#ffffff', '#a1a1aa', '#09090b'],
    blur: 40,
    fonts: {
      display: 'anton',
      heading: 'montserrat',
      body: 'inter',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: 'montserrat',
      badgeSubtitle: 'jetbrainsmono',
      cjk: 'sans',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#e4e4e7',
      accent: '#ffffff',
      accentInk: '#09090b',
      muted: '#d4d4d8',
      surface: '#09090b',
      stroke: '#09090b',
      border: '#e4e4e7',
      glow: '#ffffff',
      progressBar: '#ffffff',
      frameBorder: '#ffffff',
    },
    style: {
      heroStyle: 'soft-shadow',
      badgeStyle: 'editorial',
      badgeRadius: 4,
      badgeBorderWidth: 1,
      kickerSpacing: 3,
      kickerUppercase: true,
    },
    ranking: {
      cardBg: 'rgba(9, 9, 11, 0.94)',
      totalBg: 'rgba(9, 9, 11, 0.98)',
      totalBorder: '#e4e4e7',
      totalGlow: 'rgba(255, 255, 255, 0.35)',
    },
  },
];

const VALID_THEME_BADGE_STYLES = new Set<string>(['editorial', 'doodle', 'manga', 'cyber']);
const BADGE_CAPABLE_DISPLAY_FONTS = new Set<string>([
  'spacegrotesk', 'rubik', 'syne', 'orbitron', 'playfair', 'cinzel', 'bangers', 'anton',
]);
const SERIF_BADGE_FONTS = new Set<string>(['playfair', 'cinzel']);

function isThemeBadgeStyle(value: unknown): value is ThemeBadgeStyle {
  return typeof value === 'string' && VALID_THEME_BADGE_STYLES.has(value);
}

export function inferThemeBadgeStyle(theme?: { style?: ThemeStyle } | null): ThemeBadgeStyle {
  const explicit = theme?.style?.badgeStyle;
  if (isThemeBadgeStyle(explicit)) return explicit;
  if (theme?.style?.lightSurface) return 'editorial';
  if (theme?.style?.heroStyle === 'hard-shadow') return 'manga';
  if (theme?.style?.heroStyle === 'glow') return 'cyber';
  return 'doodle';
}

function deriveCustomBadgeFonts(
  displayFont: string,
  badgeStyle: ThemeBadgeStyle,
): { badge: string; badgeSubtitle: string; cjk: ThemeCjkStyle } {
  let badge = BADGE_CAPABLE_DISPLAY_FONTS.has(displayFont) ? displayFont : null;
  if (!badge) {
    if (badgeStyle === 'cyber') badge = 'orbitron';
    else if (badgeStyle === 'manga') badge = 'oswald';
    else if (badgeStyle === 'editorial') badge = 'montserrat';
    else badge = 'rubik';
  }
  const badgeSubtitle = badgeStyle === 'manga'
    ? 'oswald'
    : badgeStyle === 'doodle'
      ? 'poppins'
      : 'jetbrainsmono';
  const cjk: ThemeCjkStyle = SERIF_BADGE_FONTS.has(badge) || SERIF_BADGE_FONTS.has(displayFont) ? 'serif' : 'sans';
  return { badge, badgeSubtitle, cjk };
}

function normalizeCustomTheme(item: ActiveTemplateTheme): ActiveTemplateTheme {
  const resolvedBadgeStyle = inferThemeBadgeStyle(item);
  const existingFonts: Partial<ActiveThemeFonts> = item.fonts || {};
  const fallbackBadge = existingFonts.badge || existingFonts.heading || existingFonts.display || 'spacegrotesk';
  const fallbackSubtitle = existingFonts.badgeSubtitle || existingFonts.mono || existingFonts.body || 'jetbrainsmono';
  const fallbackCjk: ThemeCjkStyle = existingFonts.cjk
    || (SERIF_BADGE_FONTS.has(fallbackBadge) || (existingFonts.display ? SERIF_BADGE_FONTS.has(existingFonts.display) : false) ? 'serif' : 'sans');
  return {
    ...item,
    fonts: {
      display: existingFonts.display || 'anton',
      heading: existingFonts.heading || 'montserrat',
      body: existingFonts.body || 'poppins',
      script: existingFonts.script || 'caveat',
      mono: existingFonts.mono || 'jetbrainsmono',
      ...existingFonts,
      badge: fallbackBadge,
      badgeSubtitle: fallbackSubtitle,
      cjk: fallbackCjk,
    },
    style: {
      ...(item.style || {}),
      badgeStyle: resolvedBadgeStyle,
    },
  };
}

function isLightHex(hex: unknown): boolean {
  const clean = String(hex || '').replace(/^#/, '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 155;
}

function isStoredCustomTheme(item: unknown): item is ActiveTemplateTheme {
  if (!item || typeof item !== 'object') return false;
  const record = item as Record<string, unknown>;
  return Boolean(record.id && record.name && record.colors && record.fonts);
}

function parseCustomThemesList(raw: unknown): ActiveTemplateTheme[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.filter(isStoredCustomTheme).map(normalizeCustomTheme);
}

export async function hydrateCustomThemes(): Promise<ActiveTemplateTheme[]> {
  const loaded = await hydrateOrMigrateJsonPref<ActiveTemplateTheme[]>({
    key: 'custom-themes',
    legacyStorageKey: CUSTOM_THEMES_STORAGE_KEY,
    parse: parseCustomThemesList,
    fallback: [],
  });
  cachedCustomThemes = loaded;
  notifyCustomThemesListeners();
  return [...cachedCustomThemes];
}

export function subscribeCustomThemes(listener: () => void): () => void {
  customThemesListeners.add(listener);
  return () => {
    customThemesListeners.delete(listener);
  };
}

export function loadCustomThemes(): ActiveTemplateTheme[] {
  return [...cachedCustomThemes];
}

export function saveCustomThemes(themes: TemplateTheme[]): boolean {
  const safe = Array.isArray(themes)
    ? themes.filter(isStoredCustomTheme).map(normalizeCustomTheme)
    : [];
  cachedCustomThemes = safe;
  notifyCustomThemesListeners();
  void writeAppPref('custom-themes', JSON.stringify(safe)).catch((error) => {
    console.warn('[prefs] No se pudieron guardar los temas personalizados:', error);
  });
  return true;
}

export function createCustomTheme({
  name,
  accent = '#22d3ee',
  mode = 'dark',
  displayFont = 'anton',
  badgeStyle = null,
}: CreateCustomThemeInput): ActiveTemplateTheme {
  const safeAccent = /^#[0-9a-fA-F]{6}$/.test(String(accent || '')) ? accent.toLowerCase() : '#22d3ee';
  const isLight = mode === 'light';
  const surface = isLight ? '#faf7f2' : '#080e1c';
  const accentInk = isLightHex(safeAccent) ? '#080e1c' : '#ffffff';
  const muted = isLight ? '#111827' : '#e2e8f0';
  const safeName = String(name || '').trim() || 'Mi tema';
  const safeDisplayFont = displayFont || 'anton';
  const resolvedBadgeStyle: ThemeBadgeStyle = isThemeBadgeStyle(badgeStyle)
    ? badgeStyle
    : (isLight ? 'editorial' : 'cyber');
  const badgeFonts = deriveCustomBadgeFonts(safeDisplayFont, resolvedBadgeStyle);
  const uid = `custom-theme-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  return {
    id: uid,
    isCustom: true,
    name: safeName,
    description: isLight ? 'Tema personalizado claro' : 'Tema personalizado oscuro',
    swatches: [safeAccent, isLight ? '#faf7f2' : '#ffffff', surface],
    blur: 35,
    fonts: {
      display: safeDisplayFont,
      heading: 'montserrat',
      body: 'poppins',
      script: 'caveat',
      mono: 'jetbrainsmono',
      badge: badgeFonts.badge,
      badgeSubtitle: badgeFonts.badgeSubtitle,
      cjk: badgeFonts.cjk,
    },
    colors: {
      primary: '#ffffff',
      secondary: safeAccent,
      accent: safeAccent,
      accentInk,
      muted,
      surface,
      stroke: '#080e1c',
      border: safeAccent,
      glow: safeAccent,
      progressBar: safeAccent,
      frameBorder: safeAccent,
    },
    style: {
      heroStyle: isLight ? 'soft-shadow' : 'glow',
      badgeStyle: resolvedBadgeStyle,
      badgeRadius: 10,
      badgeBorderWidth: 1.5,
      kickerSpacing: 2,
      kickerUppercase: true,
      lightSurface: isLight,
    },
    ranking: {
      cardBg: isLight ? 'rgba(250, 247, 242, 0.94)' : 'rgba(8, 14, 28, 0.92)',
      totalBg: 'rgba(8, 14, 28, 0.96)',
      totalBorder: safeAccent,
      totalGlow: `${safeAccent}77`,
    },
  };
}

export function getAllThemes(): TemplateTheme[] {
  return [...TEMPLATE_THEMES, ...loadCustomThemes()];
}

export function getTemplateTheme(themeId?: string | null): ActiveTemplateTheme | null {
  if (!themeId || themeId === DEFAULT_THEME_ID) return null;
  const found = getAllThemes().find((theme) => theme.id === themeId);
  return found && !found.isDefault ? found : null;
}

function inferRole(text: ThemeTextLike): string {
  if (text.themeRole) return text.themeRole;
  if (text.collaborativeField === 'heading') return text.bgEnabled ? 'pill-dark' : 'hero';
  if (text.collaborativeField === 'position') return 'hero-accent';
  if (text.collaborativeField === 'song') return 'title';
  if (text.collaborativeField === 'artist') return text.bgEnabled ? 'pill-surface-accent' : 'subtitle';
  if (text.font === 'pacifico' || text.font === 'caveat' || text.font === 'permanentmarker') return 'script';
  if (text.font === 'jetbrainsmono') return 'kicker';
  if (text.bgEnabled) {
    const darkBg = /^#(0|1)/i.test(String(text.bgColor || ''));
    return darkBg ? 'pill-dark' : 'pill-accent';
  }
  if ((Number(text.size) || 0) >= 85) return 'hero';
  if ((Number(text.size) || 0) >= 48) return 'title';
  return 'subtitle';
}

function applyHeroFinish(patch: Partial<ThemeTextLike>, theme: ActiveTemplateTheme, isAccent = false): void {
  const { colors, style = {} } = theme;
  const finish = style.heroStyle || 'stroke';
  if (finish === 'glow') {
    patch.strokeEnabled = true;
    patch.strokeColor = colors.stroke;
    patch.strokeWidth = 3;
    patch.shadowEnabled = true;
    patch.shadowColor = isAccent ? (colors.glow || colors.accent) : colors.stroke;
    patch.shadowBlur = isAccent ? 20 : 12;
    patch.shadowOffsetX = 0;
    patch.shadowOffsetY = 3;
  } else if (finish === 'soft-shadow') {
    patch.strokeEnabled = false;
    patch.shadowEnabled = true;
    patch.shadowColor = '#000000';
    patch.shadowBlur = 16;
    patch.shadowOffsetX = 0;
    patch.shadowOffsetY = 4;
  } else if (finish === 'hard-shadow') {
    patch.strokeEnabled = true;
    patch.strokeColor = colors.stroke;
    patch.strokeWidth = 4;
    patch.shadowEnabled = true;
    patch.shadowColor = isAccent ? colors.stroke : (colors.accent || '#000000');
    patch.shadowBlur = 0;
    patch.shadowOffsetX = 5;
    patch.shadowOffsetY = 5;
  } else {
    patch.strokeEnabled = true;
    patch.strokeColor = colors.stroke;
    patch.shadowEnabled = false;
  }
}

export function applyThemeToText<T extends ThemeTextLike>(
  text: T,
  theme: ActiveTemplateTheme | null | undefined,
): T {
  if (!theme) return text;
  const role = inferRole(text);
  const { colors, fonts, style = {} } = theme;
  const patch: Partial<ThemeTextLike> = {};
  const isClassicBadge = text.badgeStyle === 'classic';
  const rawContent = String(text.text || '');
  const canAutoUpgradeBadge = !isClassicBadge
    && text.badgeStyle == null
    && !rawContent.includes('\n')
    && rawContent.length <= 48;
  const badgeFont = fonts.badge || fonts.heading;

  switch (role) {
    case 'pill-accent':
      patch.font = isClassicBadge ? fonts.heading : badgeFont;
      patch.color = colors.accentInk;
      patch.bgEnabled = true;
      patch.bgColor = colors.accent;
      patch.bgRadius = style.badgeRadius ?? text.bgRadius ?? 10;
      patch.bgBorderWidth = 0;
      patch.strokeEnabled = false;
      patch.shadowEnabled = false;
      if (canAutoUpgradeBadge) patch.badgeStyle = 'auto';
      if (style.kickerSpacing !== undefined) patch.letterSpacing = style.kickerSpacing;
      if (style.kickerUppercase !== undefined) patch.uppercase = style.kickerUppercase;
      break;
    case 'pill-dark':
      patch.font = isClassicBadge ? (fonts.mono || fonts.heading) : badgeFont;
      patch.color = colors.muted;
      patch.bgEnabled = true;
      patch.bgColor = colors.surface;
      patch.bgRadius = style.badgeRadius ?? text.bgRadius ?? 10;
      patch.bgBorderWidth = style.badgeBorderWidth ?? 0;
      patch.bgBorderColor = colors.border || colors.accent;
      patch.strokeEnabled = false;
      patch.shadowEnabled = false;
      if (canAutoUpgradeBadge) patch.badgeStyle = 'auto';
      if (style.kickerSpacing !== undefined) patch.letterSpacing = style.kickerSpacing;
      break;
    case 'pill-surface-accent':
      patch.font = isClassicBadge ? fonts.heading : badgeFont;
      patch.color = style.lightSurface ? colors.accent : colors.accent;
      patch.bgEnabled = true;
      patch.bgColor = colors.surface;
      patch.bgRadius = style.badgeRadius ?? text.bgRadius ?? 10;
      patch.bgBorderWidth = style.badgeBorderWidth ?? 1;
      patch.bgBorderColor = colors.border || colors.accent;
      patch.strokeEnabled = false;
      patch.shadowEnabled = false;
      if (canAutoUpgradeBadge) patch.badgeStyle = 'auto';
      break;
    case 'hero':
      patch.font = fonts.display;
      patch.color = colors.primary;
      applyHeroFinish(patch, theme, false);
      break;
    case 'hero-accent':
      patch.font = fonts.display;
      patch.color = colors.secondary;
      applyHeroFinish(patch, theme, true);
      break;
    case 'title':
      patch.font = fonts.heading;
      patch.color = colors.primary;
      if (style.heroStyle === 'soft-shadow') {
        patch.strokeEnabled = false;
        patch.shadowEnabled = true;
        patch.shadowColor = '#000000';
        patch.shadowBlur = 12;
        patch.shadowOffsetX = 0;
        patch.shadowOffsetY = 3;
      } else if (text.strokeEnabled) {
        patch.strokeColor = colors.stroke;
      }
      break;
    case 'subtitle':
      patch.font = fonts.body;
      patch.color = colors.secondary;
      if (style.heroStyle === 'soft-shadow') {
        patch.strokeEnabled = false;
        patch.shadowEnabled = true;
        patch.shadowColor = '#000000';
        patch.shadowBlur = 10;
        patch.shadowOffsetX = 0;
        patch.shadowOffsetY = 2;
      } else if (text.strokeEnabled) {
        patch.strokeColor = colors.stroke;
      }
      break;
    case 'script':
      patch.font = fonts.script;
      patch.color = colors.primary;
      if (text.strokeEnabled) patch.strokeColor = colors.stroke;
      break;
    case 'script-accent':
      patch.font = fonts.script;
      patch.color = colors.accent;
      if (text.strokeEnabled) patch.strokeColor = colors.stroke;
      break;
    case 'kicker':
    default:
      patch.font = text.bgEnabled && !isClassicBadge ? badgeFont : (fonts.mono || fonts.heading);
      patch.color = colors.muted;
      if (text.bgEnabled) {
        patch.bgColor = colors.surface;
        patch.bgRadius = style.badgeRadius ?? text.bgRadius ?? 8;
        patch.bgBorderWidth = style.badgeBorderWidth ?? 0;
        patch.bgBorderColor = colors.border || colors.accent;
        if (canAutoUpgradeBadge) patch.badgeStyle = 'auto';
      }
      if (style.kickerSpacing !== undefined) patch.letterSpacing = style.kickerSpacing;
      break;
  }

  if (text.animation?.type === 'karaoke') {
    patch.karaokeColor = colors.accent;
    if (text.karaokeBgEnabled) {
      patch.karaokeBgColor = colors.accent;
    }
  }

  return {
    ...text,
    ...patch,
    themeRole: role,
  };
}

export function resolveTemplateWithTheme<T extends ThemeTemplateLike>(
  template: T,
  themeId?: string | null,
): T {
  const theme = getTemplateTheme(themeId);
  if (!template || !theme) return template;
  return {
    ...template,
    font: theme.fonts.heading,
    color: theme.colors.primary,
    blur: theme.blur ?? template.blur,
    progressBarColor: theme.colors.progressBar || theme.colors.accent,
    frameBorderColor: theme.colors.frameBorder || theme.colors.accent,
    texts: (template.texts || []).map((text) => applyThemeToText(text, theme)),
  };
}

const ORIGINAL_ROLE_KEYS = [
  'font', 'color', 'bgEnabled', 'bgColor', 'bgRadius', 'bgBorderWidth', 'bgBorderColor',
  'badgeStyle',
  'strokeEnabled', 'strokeColor', 'strokeWidth',
  'shadowEnabled', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY',
  'letterSpacing', 'uppercase', 'karaokeColor', 'karaokeBgColor',
] as const;

export function applyThemeToDocument<T extends ThemeDocumentLike>(
  document: T,
  themeId?: string | null,
  templates: ThemeTemplateLike[] = [],
): T {
  const theme = getTemplateTheme(themeId);
  if (!theme) {
    const baseTemplate = Array.isArray(templates)
      ? templates.find((tpl) => tpl.id === document.meta?.templateId)
      : null;
    if (!baseTemplate) {
      return {
        ...document,
        meta: {
          ...document.meta,
          themeId: DEFAULT_THEME_ID,
          progressBarColor: null,
          frameBorderColor: null,
        },
      };
    }
    const baseTexts = baseTemplate.texts || [];
    const findOriginal = (text: ThemeTextLike, phase?: string): ThemeTextLike | null => (
      baseTexts.find((item) => (!phase || item.phase === phase) && text.dataKey && item.dataKey === text.dataKey)
      || baseTexts.find((item) => (!phase || item.phase === phase) && text.collaborativeField && item.collaborativeField === text.collaborativeField)
      || baseTexts.find((item) => (!phase || item.phase === phase) && text.themeRole && item.themeRole === text.themeRole)
      || baseTexts.find((item) => text.themeRole && item.themeRole === text.themeRole)
      || null
    );
    return {
      ...document,
      meta: {
        ...document.meta,
        themeId: DEFAULT_THEME_ID,
        progressBarColor: baseTemplate.progressBarColor ?? null,
        frameBorderColor: baseTemplate.frameBorderColor ?? null,
        ...(document.meta?.blurEnabled !== false && Number.isFinite(baseTemplate.blur)
          ? { blur: baseTemplate.blur }
          : {}),
      },
      clips: (document.clips || []).map((clip) => ({
        ...clip,
        texts: (clip.texts || []).map((text) => {
          const orig = findOriginal(text, clip.templatePhase);
          if (!orig) return text;
          const restored: Record<string, unknown> = { ...text };
          for (const key of ORIGINAL_ROLE_KEYS) {
            if (orig[key] !== undefined) restored[key] = orig[key];
            else if (key === 'bgEnabled' || key === 'strokeEnabled' || key === 'shadowEnabled' || key === 'uppercase') restored[key] = false;
            else if (key === 'bgBorderWidth' || key === 'letterSpacing' || key === 'shadowOffsetX') restored[key] = 0;
            else if (key === 'karaokeColor' || key === 'karaokeBgColor' || key === 'badgeStyle') restored[key] = null;
          }
          return restored as ThemeTextLike;
        }),
      })),
    };
  }
  return {
    ...document,
    meta: {
      ...document.meta,
      themeId: theme.id,
      progressBarColor: theme.colors.progressBar || theme.colors.accent,
      frameBorderColor: theme.colors.frameBorder || theme.colors.accent,
      ...(document.meta?.blurEnabled !== false && Number.isFinite(theme.blur)
        ? { blur: theme.blur }
        : {}),
    },
    clips: (document.clips || []).map((clip) => ({
      ...clip,
      texts: (clip.texts || []).map((text) => applyThemeToText(text, theme)),
    })),
  };
}
