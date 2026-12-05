export const BUILTIN_THEMES = [
  {
    id: 'default_dark',
    name: '星穹深空（默认）',
    group: '预设',
    isLight: false,
    colors: {
      bgApp: '#020617', bgPanel: '#0f172a', bgElevated: '#1e293b',
      borderSubtle: '#1e293b', borderStrong: '#334155',
      textMain: '#f1f5f9', textMuted: '#94a3b8',
      accent: '#4f46e5', accentSoft: 'rgba(79,70,229,0.22)', accentText: '#c7d2fe'
    }
  },
  {
    id: 'everforest_dark',
    name: 'Everforest Dark',
    group: '经典配色',
    isLight: false,
    colors: {
      bgApp: '#272e33', bgPanel: '#2e383c', bgElevated: '#374145',
      borderSubtle: '#414b50', borderStrong: '#4f5b58',
      textMain: '#d3c6aa', textMuted: '#9da9a0',
      accent: '#a7c080', accentSoft: 'rgba(167,192,128,0.20)', accentText: '#a7c080'
    }
  },
  {
    id: 'gruvbox_dark',
    name: 'Gruvbox Dark',
    group: '经典配色',
    isLight: false,
    colors: {
      bgApp: '#1d2021', bgPanel: '#282828', bgElevated: '#3c3836',
      borderSubtle: '#3c3836', borderStrong: '#504945',
      textMain: '#ebdbb2', textMuted: '#a89984',
      accent: '#d79921', accentSoft: 'rgba(215,153,33,0.22)', accentText: '#fabd2f'
    }
  },
  {
    id: 'tokyo_night',
    name: 'Tokyo Night',
    group: '经典配色',
    isLight: false,
    colors: {
      bgApp: '#1a1b26', bgPanel: '#24283b', bgElevated: '#292e42',
      borderSubtle: '#2f3549', borderStrong: '#414868',
      textMain: '#c0caf5', textMuted: '#9aa5ce',
      accent: '#7aa2f7', accentSoft: 'rgba(122,162,247,0.22)', accentText: '#7dcfff'
    }
  },
  {
    id: 'catppuccin_mocha',
    name: 'Catppuccin Mocha',
    group: '经典配色',
    isLight: false,
    colors: {
      bgApp: '#181825', bgPanel: '#1e1e2e', bgElevated: '#313244',
      borderSubtle: '#313244', borderStrong: '#45475a',
      textMain: '#cdd6f4', textMuted: '#a6adc8',
      accent: '#cba6f7', accentSoft: 'rgba(203,166,247,0.22)', accentText: '#cba6f7'
    }
  },
  {
    id: 'nord',
    name: 'Nord 极地',
    group: '经典配色',
    isLight: false,
    colors: {
      bgApp: '#242933', bgPanel: '#2e3440', bgElevated: '#3b4252',
      borderSubtle: '#3b4252', borderStrong: '#4c566a',
      textMain: '#eceff4', textMuted: '#aeb7c7',
      accent: '#88c0d0', accentSoft: 'rgba(136,192,208,0.20)', accentText: '#8fbcbb'
    }
  },
  {
    id: 'teyvat_parchment',
    name: '提瓦特 · 晨风羊皮（浅色）',
    group: '世界主题',
    isLight: true,
    colors: {
      bgApp: '#f4eee1', bgPanel: '#fbf7ee', bgElevated: '#e8dec8',
      borderSubtle: '#dcd0b8', borderStrong: '#c5b496',
      textMain: '#2b241c', textMuted: '#685b4c',
      accent: '#2c7a6b', accentSoft: 'rgba(44,122,107,0.16)', accentText: '#1f5f53'
    }
  },
  {
    id: 'xianxia_ink',
    name: '修仙 · 青云水墨',
    group: '世界主题',
    isLight: false,
    colors: {
      bgApp: '#121716', bgPanel: '#19211f', bgElevated: '#232e2b',
      borderSubtle: '#2a3834', borderStrong: '#3b4f4a',
      textMain: '#e5e0d4', textMuted: '#99a8a2',
      accent: '#42a68d', accentSoft: 'rgba(66,166,141,0.22)', accentText: '#7ad6be'
    }
  },
  {
    id: 'cthulhu_abyss',
    name: '克系 · 迷雾深海',
    group: '世界主题',
    isLight: false,
    colors: {
      bgApp: '#0b1215', bgPanel: '#101b20', bgElevated: '#18282f',
      borderSubtle: '#1e323a', borderStrong: '#2c4854',
      textMain: '#d2e0de', textMuted: '#869fa1',
      accent: '#3b9b8e', accentSoft: 'rgba(59,155,142,0.22)', accentText: '#6ed1c2'
    }
  },
  {
    id: 'cyber_neon',
    name: '赛博 · 霓虹夜城',
    group: '世界主题',
    isLight: false,
    colors: {
      bgApp: '#0c0918', bgPanel: '#141026', bgElevated: '#21193d',
      borderSubtle: '#2a204d', borderStrong: '#403170',
      textMain: '#f1ebff', textMuted: '#a698c9',
      accent: '#ec4899', accentSoft: 'rgba(236,72,153,0.22)', accentText: '#f472b6'
    }
  }
];

const LS_ACTIVE = 'trail_theme_active';
const LS_CUSTOM = 'trail_theme_custom_list';

function readCustomThemes() {
  try {
    const arr = JSON.parse(localStorage.getItem(LS_CUSTOM) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

export const themeState = $state({
  activeId: localStorage.getItem(LS_ACTIVE) || 'default_dark',
  customThemes: readCustomThemes()
});

export function getAllThemes() {
  return [...BUILTIN_THEMES, ...themeState.customThemes];
}

export function getActiveTheme() {
  return getAllThemes().find(t => t.id === themeState.activeId) || BUILTIN_THEMES[0];
}

export function applyThemeToDom(theme = getActiveTheme()) {
  const root = document.documentElement;
  if (!theme || theme.id === 'default_dark') {
    root.removeAttribute('data-theme');
    root.removeAttribute('data-theme-light');
    return;
  }
  root.setAttribute('data-theme', 'custom');
  if (theme.isLight) root.setAttribute('data-theme-light', 'true');
  else root.removeAttribute('data-theme-light');

  const c = theme.colors || BUILTIN_THEMES[0].colors;
  root.style.setProperty('--t-bg-app', c.bgApp || '#020617');
  root.style.setProperty('--t-bg-panel', c.bgPanel || '#0f172a');
  root.style.setProperty('--t-bg-elevated', c.bgElevated || '#1e293b');
  root.style.setProperty('--t-border-subtle', c.borderSubtle || '#1e293b');
  root.style.setProperty('--t-border-strong', c.borderStrong || '#334155');
  root.style.setProperty('--t-text-main', c.textMain || '#f1f5f9');
  root.style.setProperty('--t-text-muted', c.textMuted || '#94a3b8');
  root.style.setProperty('--t-accent', c.accent || '#4f46e5');
  root.style.setProperty('--t-accent-soft', c.accentSoft || 'rgba(79,70,229,0.22)');
  root.style.setProperty('--t-accent-text', c.accentText || '#c7d2fe');
}

export function selectTheme(id) {
  themeState.activeId = id;
  try { localStorage.setItem(LS_ACTIVE, id); } catch {}
  applyThemeToDom(getActiveTheme());
}

export function saveCustomTheme(themeObj) {
  const id = themeObj.id && !BUILTIN_THEMES.some(b => b.id === themeObj.id)
    ? String(themeObj.id)
    : `ct_${Date.now().toString(36)}`;
  const clean = {
    id,
    name: String(themeObj.name || '自定义主题').trim().slice(0, 40),
    group: '自定义',
    isLight: Boolean(themeObj.isLight),
    colors: { ...BUILTIN_THEMES[0].colors, ...(themeObj.colors || {}) }
  };
  themeState.customThemes = [...themeState.customThemes.filter(t => t.id !== id), clean];
  try { localStorage.setItem(LS_CUSTOM, JSON.stringify(themeState.customThemes)); } catch {}
  selectTheme(id);
  return clean;
}

export function deleteCustomTheme(id) {
  themeState.customThemes = themeState.customThemes.filter(t => t.id !== id);
  try { localStorage.setItem(LS_CUSTOM, JSON.stringify(themeState.customThemes)); } catch {}
  if (themeState.activeId === id) selectTheme('default_dark');
}

export function initTheme() {
  applyThemeToDom(getActiveTheme());
}
