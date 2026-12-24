// Transport du flux public des nouveautés. Le processus principal ne fait que
// transporter du texte : l'interface le valide avec `parseChangelogEntries`.
export const CHANGELOG_FEED_URL = 'https://syllll.github.io/actograph-v3/changelog.json';
const TIMEOUT_MS = 8_000;
const MAX_BYTES = 512 * 1024;

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

async function readText(response: Response): Promise<string | null> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString('utf8');
    bytes += value.byteLength;
    if (bytes > MAX_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

/** Texte brut du flux, ou `null` s'il est indisponible. Ne lève jamais d'erreur. */
export async function fetchChangelogFeed(fetchImpl: Fetch): Promise<string | null> {
  const abort = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  // Le délai couvre aussi la lecture du corps, même si `fetchImpl` ignore le signal.
  const deadline = new Promise<null>((resolve) => {
    timer = setTimeout(() => {
      resolve(null);
      abort.abort();
    }, TIMEOUT_MS);
  });
  const read = async (): Promise<string | null> => {
    try {
      const response = await fetchImpl(CHANGELOG_FEED_URL, {
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-cache',
        signal: abort.signal,
      });
      if (response.status !== 200) {
        await response.body?.cancel();
        return null;
      }
      return await readText(response);
    } catch {
      return null;
    }
  };
  try {
    return await Promise.race([read(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}
