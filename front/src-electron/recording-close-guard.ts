export type RecordingCloseReply = 'asked' | 'confirmed' | 'cancelled';

interface RecordingCloseGuardOptions {
  /** Ouvre la question dans la fenêtre principale. */
  ask: () => void;
  closeWindow: () => void;
  quit: () => void;
  replyTimeoutMs?: number;
  forcedMs?: number;
}

/**
 * Retient la fermeture demandée par l'utilisateur pendant un enregistrement,
 * le temps de lui poser la question. Ne retient jamais l'arrêt de l'ordinateur,
 * ni une fenêtre qui ne répond plus.
 */
export class RecordingCloseGuard {
  private recording = false;
  private forced = false;
  private pending?: 'close' | 'quit';
  private replyTimer?: ReturnType<typeof setTimeout>;
  private forcedTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly options: RecordingCloseGuardOptions) {}

  setRecording(recording: boolean): void {
    this.recording = recording;
  }

  /** La fenêtre a disparu, planté ou rechargé : plus personne ne peut répondre. */
  reset(): void {
    this.recording = false;
    this.settle();
  }

  /** Fermeture imposée (arrêt de l'ordinateur). Il peut être annulé ailleurs, d'où le délai. */
  forceClose(): void {
    this.forced = true;
    clearTimeout(this.forcedTimer);
    this.forcedTimer = setTimeout(() => {
      this.forced = false;
    }, this.options.forcedMs ?? 60_000);
    this.forcedTimer.unref?.();
  }

  /** Vrai si la fermeture doit attendre la réponse de l'utilisateur. */
  hold(action: 'close' | 'quit'): boolean {
    if (this.forced) return false;
    if (this.pending) {
      // Question déjà ouverte : une demande de quitter l'emporte sur la fenêtre.
      if (action === 'quit') this.pending = 'quit';
      return true;
    }
    if (!this.recording) return false;
    this.pending = action;
    this.replyTimer = setTimeout(() => this.proceed(), this.options.replyTimeoutMs ?? 3_000);
    this.options.ask();
    return true;
  }

  reply(reply: RecordingCloseReply): void {
    if (!this.pending) return;
    if (reply === 'asked') clearTimeout(this.replyTimer);
    else if (reply === 'confirmed') this.proceed();
    else if (reply === 'cancelled') this.settle();
  }

  private proceed(): void {
    const action = this.pending;
    this.reset();
    if (action === 'quit') this.options.quit();
    else if (action === 'close') this.options.closeWindow();
  }

  private settle(): void {
    clearTimeout(this.replyTimer);
    this.pending = undefined;
  }
}
