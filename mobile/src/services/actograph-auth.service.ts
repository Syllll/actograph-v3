import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import { Preferences } from '@capacitor/preferences';
import { CapacitorHttp, type HttpResponse } from '@capacitor/core';

const ACTOGRAPH_API_URL = 'https://actograph.io/api';

export const CLOUD_UNREACHABLE_MESSAGE =
  'Le cloud est injoignable. Vérifiez votre connexion internet, puis réessayez.';

const STORAGE_KEYS = {
  TOKEN: 'actograph_token',
  EMAIL: 'actograph_email',
  // Stockage sécurisé : jeton de session, qui ne donne accès qu'au cloud.
  SESSION: 'actograph_session',
  // Mot de passe gardé jusqu'à la 1.3.9 : échangé contre un jeton, puis effacé.
  LEGACY_PASSWORD: 'actograph_password',
};

/**
 * - `credentials` : mot de passe refusé, session expirée, coupée ou illisible. Seule une nouvelle saisie débloque.
 * - `unavailable` : réseau ou serveur en panne. Réessayer peut suffire.
 */
export type CloudFailureReason = 'credentials' | 'unavailable';

export interface ILoginResult {
  success: boolean;
  error?: string;
  reason?: CloudFailureReason;
  /** Faux si le téléphone n'a pas pu garder la session : il faudra ressaisir le mot de passe. */
  sessionSaved?: boolean;
}

/**
 * Service d'authentification vers actograph.io
 *
 * Le mot de passe n'est jamais gardé. La connexion donne un jeton d'accès (6 h) et
 * un jeton de session, rangé dans le stockage sécurisé, qui sert à renouveler le
 * premier. Le serveur ferme la session après 180 jours sans usage, à la
 * déconnexion ou quand le mot de passe change.
 */
class ActographAuthService {
  private token: string | null = null;
  private email: string | null = null;
  private reconnectPromise: Promise<ILoginResult> | null = null;
  // Change à chaque connexion ou déconnexion : une réponse tardive ne doit pas
  // rouvrir le compte précédent.
  private generation = 0;

  /**
   * Initialise le service en chargeant les credentials sauvegardés
   */
  async init(): Promise<void> {
    await this.loadStoredCredentials();
    if (await this.readSecure(STORAGE_KEYS.LEGACY_PASSWORD)) {
      void this.tryAutoReconnect();
    }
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

  private async readSecure(key: string): Promise<string | null> {
    try {
      return (await SecureStoragePlugin.get({ key })).value || null;
    } catch {
      // Le plugin lève la même erreur si la clé n'existe pas ou n'est plus lisible
      return null;
    }
  }

  private async removeSecure(key: string): Promise<void> {
    try {
      await SecureStoragePlugin.remove({ key });
    } catch {
      // La clé n'existe pas
    }
  }

  /**
   * Enregistre le jeton de session, puis le relit : sur Android, le plugin répond
   * « réussi » même quand il n'a rien écrit.
   */
  private async saveSession(session: string): Promise<boolean> {
    try {
      await SecureStoragePlugin.set({ key: STORAGE_KEYS.SESSION, value: session });
    } catch {
      console.warn('Cloud session could not be saved');
      return false;
    }
    return (await this.readSecure(STORAGE_KEYS.SESSION)) === session;
  }

  private async saveAccessToken(token: string): Promise<void> {
    this.token = token;
    await Preferences.set({ key: STORAGE_KEYS.TOKEN, value: token });
  }

  private post(path: string, data: Record<string, string>): Promise<HttpResponse> {
    return CapacitorHttp.post({
      url: `${ACTOGRAPH_API_URL}${path}`,
      headers: { 'Content-Type': 'application/json' },
      data,
    });
  }

  /**
   * Connexion à actograph.io
   */
  async login(email: string, password: string): Promise<ILoginResult> {
    return this.openSession(email, password, ++this.generation);
  }

  private async openSession(email: string, password: string, generation: number): Promise<ILoginResult> {
    try {
      const response = await this.post('/cloud-sessions', { username: email, password });
      const data = response.data;

      if (response.status === 401 && data?.code === 'invalid-credentials') {
        return { success: false, reason: 'credentials', error: 'Email ou mot de passe incorrect.' };
      }
      if (response.status === 429) {
        return {
          success: false,
          reason: 'unavailable',
          error: 'Trop de tentatives. Réessayez dans un quart d’heure.',
        };
      }
      if (response.status !== 201 || !data?.accessToken || !data?.refreshToken) {
        return this.unavailable(response.status);
      }
      if (generation !== this.generation) {
        this.revoke(data.refreshToken);
        return this.superseded();
      }

      this.email = email;
      await Preferences.set({ key: STORAGE_KEYS.EMAIL, value: email });
      await this.saveAccessToken(data.accessToken);
      const sessionSaved = await this.saveSession(data.refreshToken);
      await this.removeSecure(STORAGE_KEYS.LEGACY_PASSWORD);

      return { success: true, sessionSaved };
    } catch (error) {
      console.error('Login error:', error);
      return { success: false, reason: 'unavailable', error: CLOUD_UNREACHABLE_MESSAGE };
    }
  }

  /** Panne, ou page d'un portail Wi-Fi à la place de la réponse. */
  private unavailable(status: number): ILoginResult {
    return {
      success: false,
      reason: 'unavailable',
      error: `Le cloud ne répond pas correctement (${status}). Réessayez dans un instant.`,
    };
  }

  private superseded(): ILoginResult {
    return { success: false, reason: 'unavailable', error: 'Le compte a changé entre-temps. Réessayez.' };
  }

  /**
   * Demande l'envoi du lien pour choisir un nouveau mot de passe. Le serveur
   * répond la même chose que le compte existe ou non.
   */
  async requestPasswordReset(email: string): Promise<{ success: boolean; error?: string }> {
    try {
      const response = await this.post('/auth/forgot-password', { username: email });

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

  /** Ferme la session sur le serveur. Sans réseau, elle expirera d'elle-même. */
  private revoke(session: string): void {
    this.post('/cloud-sessions/revoke', { refreshToken: session }).catch(() => undefined);
  }

  /**
   * Déconnexion
   */
  async logout(): Promise<void> {
    this.generation++;
    this.email = null;
    this.token = null;
    const session = await this.readSecure(STORAGE_KEYS.SESSION);
    if (session) this.revoke(session);

    await Preferences.remove({ key: STORAGE_KEYS.EMAIL });
    await Preferences.remove({ key: STORAGE_KEYS.TOKEN });
    await this.removeSecure(STORAGE_KEYS.SESSION);
    await this.removeSecure(STORAGE_KEYS.LEGACY_PASSWORD);
  }

  /**
   * Obtient un nouveau jeton d'accès sans rien demander à l'utilisateur. Les appels
   * simultanés partagent la même demande.
   */
  tryAutoReconnect(): Promise<ILoginResult> {
    this.reconnectPromise ??= this.reconnect().finally(() => {
      this.reconnectPromise = null;
    });
    return this.reconnectPromise;
  }

  private async reconnect(): Promise<ILoginResult> {
    const generation = this.generation;
    const email = this.email;

    const password = await this.readSecure(STORAGE_KEYS.LEGACY_PASSWORD);
    if (password && email) {
      const result = await this.openSession(email, password, generation);
      if (result.reason === 'credentials' && generation === this.generation) {
        await this.removeSecure(STORAGE_KEYS.LEGACY_PASSWORD);
      }
      return result;
    }

    const session = await this.readSecure(STORAGE_KEYS.SESSION);
    if (!session) {
      console.warn('Cloud session missing or unreadable');
      return { success: false, reason: 'credentials' };
    }

    try {
      const response = await this.post('/cloud-sessions/refresh', { refreshToken: session });
      if (generation !== this.generation) return this.superseded();
      if (response.status === 401 && response.data?.code === 'session-expired') {
        await this.removeSecure(STORAGE_KEYS.SESSION);
        return { success: false, reason: 'credentials' };
      }
      if (response.status !== 200 || !response.data?.accessToken) {
        return this.unavailable(response.status);
      }
      await this.saveAccessToken(response.data.accessToken);
      return { success: true };
    } catch (error) {
      console.error('Reconnection error:', error);
      return { success: false, reason: 'unavailable', error: CLOUD_UNREACHABLE_MESSAGE };
    }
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
}

// Singleton
export const actographAuthService = new ActographAuthService();
