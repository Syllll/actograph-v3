import { isWeb } from 'src/platform/runtime';

export const PREFERENCES_STORAGE_KEY = 'actograph_preferences';

export interface IActographPreferences {
  locale: string;
  darkMode: boolean;
  panelTarget: 'tab' | 'window';
}

const DEFAULT_PREFERENCES: IActographPreferences = {
  locale: 'fr',
  darkMode: false,
  panelTarget: isWeb ? 'tab' : 'window',
};

export function loadPreferences(): IActographPreferences {
  try {
    const stored = localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (!stored) return { ...DEFAULT_PREFERENCES };
    const parsed = JSON.parse(stored) as Partial<IActographPreferences>;
    return {
      panelTarget: isWeb && parsed.panelTarget === 'window' ? 'window' : DEFAULT_PREFERENCES.panelTarget,
      locale: typeof parsed.locale === 'string' ? parsed.locale : DEFAULT_PREFERENCES.locale,
      darkMode: typeof parsed.darkMode === 'boolean' ? parsed.darkMode : DEFAULT_PREFERENCES.darkMode,
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePreferences(prefs: Omit<IActographPreferences, 'panelTarget'> & { panelTarget?: IActographPreferences['panelTarget'] }): void {
  try {
    localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(isWeb ? { ...loadPreferences(), ...prefs } : prefs));
  } catch (e) {
    console.warn('Failed to save preferences:', e);
  }
}
