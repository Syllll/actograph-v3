import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import { Preferences } from '@capacitor/preferences';
import { CapacitorHttp } from '@capacitor/core';

const ACTOGRAPH_API_URL = 'https://actograph.io/api';

export const CLOUD_UNREACHABLE_MESSAGE =
  'Le cloud est injoignable. Vérifiez votre connexion internet, puis réessayez.';

const STORAGE_KEYS = {
  TOKEN: 'actograph_token',
  EMAIL: 'actograph_email',
  PASSWORD: 'actograph_password', // Stocké de manière sécurisée
};

export interface IAuthToken {
  value: string;
  createdAt: string;
  id: number;
}

/**
 * - `credentials` : mot de passe refusé, absent ou illisible. Seule une nouvelle saisie débloque.
 * - `unavailable` : réseau ou serveur en panne. Réessayer peut suffire.
 */
export type CloudFailureReason = 'credentials' | 'unavailable';

export interface ILoginResult {
  success: boolean;
  error?: string;
  reason?: CloudFailureReason;
  /** Faux si le mot de passe n'a pas pu être enregistré : il faudra le ressaisir. */
  passwordSaved?: boolean;
}

/**
 * Service d'authentification vers actograph.io
 * 
 * Gère :
 * - Login avec email/password
 * - Stockage sécurisé du mot de passe (natif iOS/Android)
 * - Stockage du token et email
 * - Reconnexion automatique si token expiré
 */
class ActographAuthService {
  private token: string | null = null;
  private email: string | null = null;

  /**
   * Initialise le service en chargeant les credentials sauvegardés
   */
  async init(): Promise<void> {
    await this.loadStoredCredentials();
  }

  /**
   * Charge les credentials depuis le stockage
   */
  private async loadStoredCredentials(): Promise<void> {
    try {
      // Charger email et token depuis Preferences
      const { value: storedEmail } = await Preferences.get({ key: STORAGE_KEYS.EMAIL });
      const { value: storedToken } = await Preferences.get({ key: STORAGE_KEYS.TOKEN });

      this.email = storedEmail;
      this.token = storedToken;
    } catch (error) {
      console.error('Error loading stored credentials:', error);
    }
  }

  /**
   * Récupère le mot de passe stocké de manière sécurisée
   */
  private async getStoredPassword(): Promise<string | null> {
    try {
      const { value } = await SecureStoragePlugin.get({ key: STORAGE_KEYS.PASSWORD });
      return value;
    } catch (error) {
      // Le plugin lève la même erreur si la clé n'existe pas ou n'est plus lisible
      console.warn('Cloud password missing or unreadable');
      return null;
    }
  }

  /**
   * Enregistre le mot de passe, puis le relit : sur Android, le plugin répond
   * « réussi » même quand il n'a rien écrit.
   */
  private async savePassword(password: string): Promise<boolean> {
    try {
      await SecureStoragePlugin.set({ key: STORAGE_KEYS.PASSWORD, value: password });
    } catch (error) {
      console.warn('Cloud password could not be saved');
      return false;
    }
    return (await this.getStoredPassword()) === password;
  }

  /**
   * Sauvegarde les credentials. Un mot de passe non enregistré n'empêche pas la
   * session de s'ouvrir.
   * @returns vrai si le mot de passe est bien enregistré
   */
  private async saveCredentials(email: string, password: string, token: string): Promise<boolean> {
    // Email et token dans Preferences (normal)
    await Preferences.set({ key: STORAGE_KEYS.EMAIL, value: email });
    await Preferences.set({ key: STORAGE_KEYS.TOKEN, value: token });

    this.email = email;
    this.token = token;

    // Mot de passe dans le stockage sécurisé
    return this.savePassword(password);
  }

  /**
   * Efface tous les credentials
   */
  private async clearCredentials(): Promise<void> {
    await Preferences.remove({ key: STORAGE_KEYS.EMAIL });
    await Preferences.remove({ key: STORAGE_KEYS.TOKEN });

    try {
      await SecureStoragePlugin.remove({ key: STORAGE_KEYS.PASSWORD });
    } catch (error) {
      // Ignore si la clé n'existe pas
    }

    this.email = null;
    this.token = null;
  }

  /**
   * Connexion à actograph.io
   */
  async login(email: string, password: string): Promise<ILoginResult> {
    try {
      const response = await CapacitorHttp.post({
        url: `${ACTOGRAPH_API_URL}/auth-tokens`,
        headers: { 'Content-Type': 'application/json' },
        data: { login: email, password },
      });

      const data = response.data;

      // Le serveur refuse un mauvais mot de passe par un 400 (401 et 403 par prudence).
      if ([400, 401, 403].includes(response.status)) {
        return {
          success: false,
          reason: 'credentials',
          error: 'Email ou mot de passe incorrect.',
        };
      }

      // Panne, trop de requêtes, ou page d'un portail Wi-Fi à la place de la réponse
      if (response.status < 200 || response.status >= 300 || !data?.value) {
        return {
          success: false,
          reason: 'unavailable',
          error: `Le cloud ne répond pas correctement (${response.status}). Réessayez dans un instant.`,
        };
      }

      const passwordSaved = await this.saveCredentials(email, password, data.value);

      return { success: true, passwordSaved };
    } catch (error) {
      console.error('Login error:', error);
      return {
        success: false,
        reason: 'unavailable',
        error: CLOUD_UNREACHABLE_MESSAGE,
      };
    }
  }

  /**
   * Demande l'envoi du lien pour choisir un nouveau mot de passe. Le serveur
   * répond la même chose que le compte existe ou non.
   */
  async requestPasswordReset(email: string): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await CapacitorHttp.post({
        url: `${ACTOGRAPH_API_URL}/auth/forgot-password`,
        headers: { 'Content-Type': 'application/json' },
        data: { username: email },
      });

      if (response.status === 429) {
        return { success: false, error: 'Trop de demandes. Réessayez dans une heure.' };
      }
      if (response.status < 200 || response.status >= 300 || response.data?.success !== true) {
        return { success: false, error: CLOUD_UNREACHABLE_MESSAGE };
      }
      return { success: true };
    } catch (error) {
      console.error('Password reset request error:', error);
      return { success: false, error: CLOUD_UNREACHABLE_MESSAGE };
    }
  }

  /**
   * Déconnexion
   */
  async logout(): Promise<void> {
    await this.clearCredentials();
  }

  /**
   * Tente une reconnexion automatique avec les credentials sauvegardés
   */
  async tryAutoReconnect(): Promise<ILoginResult> {
    const password = await this.getStoredPassword();

    if (!this.email || !password) {
      return { success: false, reason: 'credentials' };
    }

    return this.login(this.email, password);
  }

  /**
   * Retourne le token actuel
   */
  getToken(): string | null {
    return this.token;
  }

  /**
   * Retourne l'email du compte connecté
   */
  getEmail(): string | null {
    return this.email;
  }

  /**
   * Vérifie si l'utilisateur est authentifié (a un token)
   */
  isAuthenticated(): boolean {
    return !!this.token;
  }

  /**
   * Vérifie si des credentials sont sauvegardés (pour reconnexion auto)
   */
  async hasStoredCredentials(): Promise<boolean> {
    const password = await this.getStoredPassword();
    return !!this.email && !!password;
  }
}

// Singleton
export const actographAuthService = new ActographAuthService();
