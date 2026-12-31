export const NEXUS_THEME_TOKENS = {
  darkBg: '#070b14',
  darkSurface: '#0f172a',
  accentBlue: '#3b82f6',
  accentPurple: '#8b5cf6',
  lightBg: '#f8fafc',
  lightSurface: '#ffffff',
} as const;

export const CHESS_THEMES = {
  classic_wood: { name: 'Classic Wood', light: '#f0d9b5', dark: '#b58863' },
  ocean_blue: { name: 'Ocean Blue', light: '#dbeafe', dark: '#1e3a8a' },
  royal_black: { name: 'Royal Black', light: '#94a3b8', dark: '#0f172a' },
  emerald: { name: 'Emerald', light: '#d1fae5', dark: '#065f46' },
  minimal_white: { name: 'Minimal White', light: '#f8fafc', dark: '#cbd5e1' },
} as const;

export const CHECKERS_THEMES = {
  classic: { name: 'Classic', light: '#e5e7eb', dark: '#374151' },
  nexus_blue: { name: 'Nexus Blue', light: '#dbeafe', dark: '#1d4ed8' },
  luxury_gold: { name: 'Luxury Gold', light: '#fef3c7', dark: '#92400e' },
  minimal_white: { name: 'Minimal White', light: '#f8fafc', dark: '#94a3b8' },
} as const;
