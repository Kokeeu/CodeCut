export const DEFAULT_THEME_ID = 'default';

export const TEMPLATE_THEMES = [
  {
    id: DEFAULT_THEME_ID,
    name: 'Original',
    description: 'Paleta propia de cada plantilla',
    swatches: ['#1688ff', '#22d3ee', '#ff2d78'],
    isDefault: true,
  },
  {
    id: 'neon-cyber',
    name: 'Neón Cyber',
    description: 'Cian eléctrico y fucsia sobre azul noche',
    swatches: ['#22d3ee', '#ff2d78', '#050a1c'],
    blur: 35,
    fonts: {
      display: 'anton',
      heading: 'montserrat',
      body: 'poppins',
      script: 'pacifico',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#ff2d78',
      accent: '#22d3ee',
      accentInk: '#050a1c',
      muted: '#cbd5e1',
      surface: '#050a1c',
      stroke: '#050a1c',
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
      display: 'anton',
      heading: 'oswald',
      body: 'montserrat',
      script: 'pacifico',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#fbbf24',
      accent: '#fbbf24',
      accentInk: '#0c0a09',
      muted: '#e5e7eb',
      surface: '#0c0a09',
      stroke: '#0c0a09',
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
      body: 'poppins',
      script: 'pacifico',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#fbbf24',
      accent: '#ff2d78',
      accentInk: '#ffffff',
      muted: '#e2e8f0',
      surface: '#0b1020',
      stroke: '#0b1020',
    },
    ranking: {
      cardBg: 'rgba(11, 16, 32, 0.92)',
      totalBg: 'rgba(11, 16, 32, 0.96)',
      totalBorder: '#ff2d78',
      totalGlow: 'rgba(255, 45, 120, 0.48)',
    },
  },
  {
    id: 'emerald-indie',
    name: 'Menta Indie',
    description: 'Verde menta editorial y tipografía limpia',
    swatches: ['#34d399', '#6ee7b7', '#071318'],
    blur: 35,
    fonts: {
      display: 'montserrat',
      heading: 'montserrat',
      body: 'poppins',
      script: 'pacifico',
    },
    colors: {
      primary: '#f8fafc',
      secondary: '#34d399',
      accent: '#34d399',
      accentInk: '#05140f',
      muted: '#cbd5e1',
      surface: '#071318',
      stroke: '#071318',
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
    description: 'Coral suave, fondo profundo y aire editorial',
    swatches: ['#fb7185', '#fda4af', '#0b080c'],
    blur: 45,
    fonts: {
      display: 'oswald',
      heading: 'oswald',
      body: 'montserrat',
      script: 'pacifico',
    },
    colors: {
      primary: '#fff7f8',
      secondary: '#fb7185',
      accent: '#fb7185',
      accentInk: '#0b080c',
      muted: '#e7e5e4',
      surface: '#0b080c',
      stroke: '#0b080c',
    },
    ranking: {
      cardBg: 'rgba(11, 8, 12, 0.92)',
      totalBg: 'rgba(11, 8, 12, 0.96)',
      totalBorder: '#fb7185',
      totalGlow: 'rgba(251, 113, 133, 0.45)',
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
      script: 'pacifico',
    },
    colors: {
      primary: '#ffffff',
      secondary: '#e4e4e7',
      accent: '#ffffff',
      accentInk: '#09090b',
      muted: '#d4d4d8',
      surface: '#09090b',
      stroke: '#09090b',
    },
    ranking: {
      cardBg: 'rgba(9, 9, 11, 0.94)',
      totalBg: 'rgba(9, 9, 11, 0.98)',
      totalBorder: '#e4e4e7',
      totalGlow: 'rgba(255, 255, 255, 0.35)',
    },
  },
];

export function getTemplateTheme(themeId) {
  if (!themeId || themeId === DEFAULT_THEME_ID) return null;
  const found = TEMPLATE_THEMES.find((theme) => theme.id === themeId);
  return found && !found.isDefault ? found : null;
}

function inferRole(text) {
  if (text.themeRole) return text.themeRole;
  if (text.collaborativeField === 'heading') return text.bgEnabled ? 'pill-dark' : 'hero';
  if (text.collaborativeField === 'position') return 'hero-accent';
  if (text.collaborativeField === 'song') return 'title';
  if (text.collaborativeField === 'artist') return text.bgEnabled ? 'pill-surface-accent' : 'subtitle';
  if (text.font === 'pacifico') return 'script';
  if (text.bgEnabled) {
    const darkBg = /^#(0|1)/i.test(String(text.bgColor || ''));
    return darkBg ? 'pill-dark' : 'pill-accent';
  }
  if ((Number(text.size) || 0) >= 85) return 'hero';
  if ((Number(text.size) || 0) >= 48) return 'title';
  return 'subtitle';
}

export function applyThemeToText(text, theme) {
  if (!theme) return text;
  const role = inferRole(text);
  const { colors, fonts } = theme;
  const patch = {};

  switch (role) {
    case 'pill-accent':
      patch.font = fonts.heading;
      patch.color = colors.accentInk;
      patch.bgEnabled = true;
      patch.bgColor = colors.accent;
      patch.strokeEnabled = false;
      break;
    case 'pill-dark':
      patch.font = fonts.heading;
      patch.color = colors.muted;
      patch.bgEnabled = true;
      patch.bgColor = colors.surface;
      patch.strokeEnabled = false;
      break;
    case 'pill-surface-accent':
      patch.font = fonts.heading;
      patch.color = colors.accent;
      patch.bgEnabled = true;
      patch.bgColor = colors.surface;
      patch.strokeEnabled = false;
      break;
    case 'hero':
      patch.font = fonts.display;
      patch.color = colors.primary;
      if (text.strokeEnabled !== false) {
        patch.strokeEnabled = true;
        patch.strokeColor = colors.stroke;
      }
      break;
    case 'hero-accent':
      patch.font = fonts.display;
      patch.color = colors.secondary;
      if (text.strokeEnabled !== false) {
        patch.strokeEnabled = true;
        patch.strokeColor = colors.stroke;
      }
      break;
    case 'title':
      patch.font = fonts.heading;
      patch.color = colors.primary;
      if (text.strokeEnabled) {
        patch.strokeColor = colors.stroke;
      }
      break;
    case 'subtitle':
      patch.font = fonts.body;
      patch.color = colors.secondary;
      if (text.strokeEnabled) {
        patch.strokeColor = colors.stroke;
      }
      break;
    case 'script':
      patch.font = fonts.script;
      patch.color = colors.primary;
      if (text.strokeEnabled) {
        patch.strokeColor = colors.stroke;
      }
      break;
    case 'script-accent':
      patch.font = fonts.script;
      patch.color = colors.accent;
      if (text.strokeEnabled) {
        patch.strokeColor = colors.stroke;
      }
      break;
    case 'kicker':
    default:
      patch.font = fonts.heading;
      patch.color = colors.muted;
      if (text.bgEnabled) {
        patch.bgColor = colors.surface;
      }
      break;
  }

  return {
    ...text,
    ...patch,
    themeRole: role,
  };
}

export function resolveTemplateWithTheme(template, themeId) {
  const theme = getTemplateTheme(themeId);
  if (!template || !theme) return template;
  return {
    ...template,
    font: theme.fonts.heading,
    color: theme.colors.primary,
    blur: theme.blur ?? template.blur,
    texts: (template.texts || []).map((text) => applyThemeToText(text, theme)),
  };
}

const ORIGINAL_ROLE_KEYS = ['font', 'color', 'bgEnabled', 'bgColor', 'strokeEnabled', 'strokeColor'];

export function applyThemeToDocument(document, themeId, templates = []) {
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
        },
      };
    }
    const baseTexts = baseTemplate.texts || [];
    const findOriginal = (text, phase) => (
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
        ...(document.meta?.blurEnabled !== false && Number.isFinite(baseTemplate.blur)
          ? { blur: baseTemplate.blur }
          : {}),
      },
      clips: (document.clips || []).map((clip) => ({
        ...clip,
        texts: (clip.texts || []).map((text) => {
          const orig = findOriginal(text, clip.templatePhase);
          if (!orig) return text;
          const restored = { ...text };
          for (const key of ORIGINAL_ROLE_KEYS) {
            if (orig[key] !== undefined) restored[key] = orig[key];
            else if (key === 'bgEnabled' || key === 'strokeEnabled') restored[key] = false;
          }
          return restored;
        }),
      })),
    };
  }
  return {
    ...document,
    meta: {
      ...document.meta,
      themeId: theme.id,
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
