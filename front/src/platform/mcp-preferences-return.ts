/** Retour aux réglages des assistants IA après une reconnexion demandée par eux. */
const RETURN_KEY = 'actograph_mcp_preferences_return';

export function rememberMcpPreferences(): void {
  try {
    sessionStorage.setItem(RETURN_KEY, '1');
  } catch {
    // Sans stockage, l'utilisateur rouvrira les préférences lui-même.
  }
}

/** Vrai une seule fois après `rememberMcpPreferences`. */
export function takeMcpPreferencesReturn(): boolean {
  try {
    const asked = sessionStorage.getItem(RETURN_KEY) !== null;
    sessionStorage.removeItem(RETURN_KEY);
    return asked;
  } catch {
    return false;
  }
}
