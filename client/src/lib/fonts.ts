export interface FontCategory {
  id: string;
  label: string;
}

export interface FontOption {
  value: string;
  label: string;
  category: string;
}

export const FONT_CATEGORIES: FontCategory[] = [
  { id: 'impact', label: 'Impacto / Display' },
  { id: 'modern', label: 'Modernas / Sans' },
  { id: 'serif', label: 'Editorial / Serif' },
  { id: 'handwritten', label: 'Manuscritas' },
  { id: 'mono', label: 'Técnicas / Mono' },
];

export const FONT_OPTIONS: FontOption[] = [
  { value: 'anton', label: 'Anton', category: 'impact' },
  { value: 'bebasneue', label: 'Bebas Neue', category: 'impact' },
  { value: 'syne', label: 'Syne', category: 'impact' },
  { value: 'bangers', label: 'Bangers', category: 'impact' },
  { value: 'orbitron', label: 'Orbitron', category: 'impact' },
  { value: 'oswald', label: 'Oswald', category: 'impact' },
  { value: 'montserrat', label: 'Montserrat', category: 'modern' },
  { value: 'poppins', label: 'Poppins', category: 'modern' },
  { value: 'spacegrotesk', label: 'Space Grotesk', category: 'modern' },
  { value: 'rubik', label: 'Rubik', category: 'modern' },
  { value: 'inter', label: 'Inter', category: 'modern' },
  { value: 'arial', label: 'Arial', category: 'modern' },
  { value: 'playfair', label: 'Playfair Display', category: 'serif' },
  { value: 'cinzel', label: 'Cinzel', category: 'serif' },
  { value: 'caveat', label: 'Caveat', category: 'handwritten' },
  { value: 'pacifico', label: 'Pacifico', category: 'handwritten' },
  { value: 'permanentmarker', label: 'Permanent Marker', category: 'handwritten' },
  { value: 'jetbrainsmono', label: 'JetBrains Mono', category: 'mono' },
];

export const FONT_CSS: Record<string, string> = {
  inter: "'Inter', sans-serif",
  montserrat: "'Montserrat', sans-serif",
  bebasneue: "'Bebas Neue', sans-serif",
  poppins: "'Poppins', sans-serif",
  oswald: "'Oswald', sans-serif",
  pacifico: "'Pacifico', cursive",
  anton: "'Anton', sans-serif",
  playfair: "'Playfair Display', serif",
  cinzel: "'Cinzel', serif",
  syne: "'Syne', sans-serif",
  bangers: "'Bangers', cursive",
  orbitron: "'Orbitron', sans-serif",
  spacegrotesk: "'Space Grotesk', sans-serif",
  rubik: "'Rubik', sans-serif",
  caveat: "'Caveat', cursive",
  permanentmarker: "'Permanent Marker', cursive",
  jetbrainsmono: "'JetBrains Mono', monospace",
  arial: 'Arial, sans-serif',
};

export interface FontGroup extends FontCategory {
  fonts: FontOption[];
}

export function getGroupedFontOptions(): FontGroup[] {
  return FONT_CATEGORIES.map((category) => ({
    ...category,
    fonts: FONT_OPTIONS.filter((font) => font.category === category.id),
  })).filter((group) => group.fonts.length > 0);
}
