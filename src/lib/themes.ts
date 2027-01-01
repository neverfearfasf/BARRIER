export type BoardThemeId = 'obsidian' | 'coral' | 'slate';

export interface BoardTheme {
  id: BoardThemeId;
  label: string;
  swatch: string;
  canvasStyle: { backgroundColor: string; backgroundImage: string };
  bezelBg: string;
  tileA: string;
  tileB: string;
  wallColor: string;
  wallGhostValid: string;
  hudBg: string;
  subtleBorder: string;
  mutedText: string;
}

export const BOARD_THEMES: Record<BoardThemeId, BoardTheme> = {
  obsidian: {
    id: 'obsidian',
    label: 'Obsidian',
    swatch: '#2C2F38',
    canvasStyle: {
      backgroundColor: '#111318',
      backgroundImage:
        'radial-gradient(ellipse 68% 50% at 50% -10%, rgba(255, 94, 91, 0.09), transparent 65%), radial-gradient(ellipse 55% 45% at 88% 92%, rgba(28, 200, 242, 0.08), transparent 60%), radial-gradient(ellipse 45% 40% at 10% 80%, rgba(245, 158, 11, 0.05), transparent 60%)',
    },
    bezelBg: '#181A21',
    tileA: '#2C2F38',
    tileB: '#282B34',
    wallColor: '#F8FAFC',
    wallGhostValid: '#F8FAFC',
    hudBg: '#1A1D25',
    subtleBorder: 'rgba(255,255,255,0.06)',
    mutedText: '#8E96A8',
  },
  coral: {
    id: 'coral',
    label: 'Coral',
    swatch: '#E8927B',
    canvasStyle: {
      backgroundColor: '#C96F59',
      backgroundImage:
        'radial-gradient(ellipse 75% 58% at 50% 0%, rgba(255, 196, 173, 0.38), transparent 68%), radial-gradient(ellipse 60% 50% at 90% 100%, rgba(168, 72, 58, 0.4), transparent 65%)',
    },
    bezelBg: '#191B20',
    tileA: '#2B2E36',
    tileB: '#262931',
    wallColor: '#FFFFFF',
    wallGhostValid: '#FFFFFF',
    hudBg: '#1B1D23',
    subtleBorder: 'rgba(255,255,255,0.1)',
    mutedText: '#D7CBC7',
  },
  slate: {
    id: 'slate',
    label: 'Slate',
    swatch: '#1E3A5F',
    canvasStyle: {
      backgroundColor: '#0C1421',
      backgroundImage:
        'radial-gradient(ellipse 70% 55% at 50% -10%, rgba(28, 200, 242, 0.14), transparent 65%), radial-gradient(ellipse 55% 45% at 10% 95%, rgba(16, 185, 129, 0.09), transparent 62%)',
    },
    bezelBg: '#121D2E',
    tileA: '#1E2C42',
    tileB: '#1A263A',
    wallColor: '#F1F5F9',
    wallGhostValid: '#E2E8F0',
    hudBg: '#152236',
    subtleBorder: 'rgba(148,163,184,0.14)',
    mutedText: '#94A3B8',
  },
};

export const THEME_ORDER: BoardThemeId[] = ['obsidian', 'coral', 'slate'];

const THEME_STORAGE_KEY = 'barrier_board_theme';

export function loadSavedTheme(): BoardThemeId {
  try {
    const val = localStorage.getItem(THEME_STORAGE_KEY);
    if (val === 'obsidian' || val === 'coral' || val === 'slate') return val;
  } catch {
    // ignore
  }
  return 'obsidian';
}

export function saveTheme(theme: BoardThemeId) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore
  }
}
