import { CHANGELOG_FEED_URL, fetchChangelogFeed } from '../changelog-feed';

const MAX_BYTES = 512 * 1024;

test('lit le flux à son adresse fixe, sans identifiant ni redirection', async () => {
  const body = '{"schema":1,"entries":[]} é';
  const fetchImpl = jest.fn(async () => new Response(body));
  await expect(fetchChangelogFeed(fetchImpl)).resolves.toBe(body);
  expect(CHANGELOG_FEED_URL).toBe('https://syllll.github.io/actograph-v3/changelog.json');
  expect(fetchImpl).toHaveBeenCalledTimes(1);
  expect(fetchImpl).toHaveBeenCalledWith(CHANGELOG_FEED_URL, expect.objectContaining({
    redirect: 'error', credentials: 'omit', signal: expect.any(AbortSignal),
  }));
});

test.each([404, 500, 201, 302])('statut %i : rien', async (status) => {
  await expect(fetchChangelogFeed(async () => new Response('{}', { status }))).resolves.toBeNull();
});

test('panne réseau : rien, sans erreur', async () => {
  await expect(fetchChangelogFeed(async () => { throw new Error('offline'); })).resolves.toBeNull();
});

test('accepte la taille maximale et arrête la lecture au-delà', async () => {
  const exact = 'a'.repeat(MAX_BYTES);
  await expect(fetchChangelogFeed(async () => new Response(exact))).resolves.toBe(exact);

  let sent = 0;
  const cancel = jest.fn();
  const endless = new ReadableStream({
    pull(controller) {
      sent += 64 * 1024;
      controller.enqueue(new Uint8Array(64 * 1024));
    },
    cancel,
  });
  await expect(fetchChangelogFeed(async () => new Response(endless))).resolves.toBeNull();
  expect(cancel).toHaveBeenCalled();
  expect(sent).toBeLessThan(2 * MAX_BYTES);
});

test('abandonne après 8 s, réponse muette ou corps interrompu', async () => {
  jest.useFakeTimers();
  try {
    let signal: AbortSignal | null | undefined;
    for (const respond of [
      () => new Promise<Response>(() => undefined),
      async () => new Response(new ReadableStream({ start() { /* n'envoie rien */ } })),
    ]) {
      const result = fetchChangelogFeed((_url, init) => { signal = init.signal; return respond(); });
      await jest.advanceTimersByTimeAsync(7_999);
      expect(signal?.aborted).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      await expect(result).resolves.toBeNull();
      expect(signal?.aborted).toBe(true);
    }
  } finally {
    jest.useRealTimers();
  }
});
