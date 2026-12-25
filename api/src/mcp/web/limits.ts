const MINUTE = 60_000;
const MAX_KEYS = 10_000;

/**
 * Compteur par minute, en mémoire : une seule instance d'API. Plein, il oublie
 * les clés les plus anciennes. Une rafale d'adresses affaiblit donc la limite
 * un instant, mais ne ferme jamais la porte aux nouveaux venus.
 */
export class RateLimit {
  private minute = -1;
  private readonly counts = new Map<string | number, number>();

  constructor(private readonly max: number) {}

  /**
   * Faux : limite atteinte pour cette clé, jusqu'à la minute suivante. Une
   * première prise plus grosse que la limite passe, mais l'épuise.
   */
  take(key: string | number, cost = 1): boolean {
    const minute = Math.floor(Date.now() / MINUTE);
    if (minute !== this.minute) {
      this.counts.clear();
      this.minute = minute;
    }
    const count = this.counts.get(key) ?? 0;
    if (count && count + cost > this.max) return false;
    if (!count && this.counts.size >= MAX_KEYS) {
      const [oldest] = this.counts.keys();
      this.counts.delete(oldest);
    }
    this.counts.set(key, count + cost);
    return true;
  }
}

export const secondsToNextMinute = () =>
  60 - (Math.floor(Date.now() / 1000) % 60);
