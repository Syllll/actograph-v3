import { randomInt } from 'node:crypto';
import { setMaxListeners } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import helpers from './helpers.cjs';

const { origin, site, credentials } = helpers;
const abort = new AbortController();
const thresholdMs = 300;
const latencies = [];
let failures = 0;

function option(values, name, fallback, min, max) {
  const value = Number(values[name] ?? fallback);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`--${name} must be an integer from ${min} to ${max}`);
  }
  return value;
}

async function call(
  base,
  path,
  { method = 'GET', body, token, status = 200 } = {},
) {
  const url = new URL(path, base);
  if (![origin, site].includes(url.origin) || url.hostname !== '127.0.0.1') {
    throw new Error('The load test requires local endpoints');
  }

  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(url, {
    method,
    body: body === undefined ? undefined : JSON.stringify(body),
    headers,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status !== status) {
    await response.body?.cancel();
    throw new Error(
      `${method} ${path}: HTTP ${response.status}, expected ${status}`,
    );
  }
  if (status === 204) return;
  return response.json();
}

function reportFailure(id, step, error) {
  failures++;
  console.error(`Synthetic session ${id}, ${step}: ${error.message}`);
}

async function connect(id) {
  const login = await call(site, '/auth/login', {
    method: 'POST',
    body: credentials(id),
  });
  if (typeof login.token !== 'string' || !login.token)
    throw new Error('Missing fixture token');
  const session = await call(origin, '/api/security/web/session', {
    method: 'POST',
    body: { siteToken: login.token },
  });
  if (typeof session.token !== 'string' || !session.token)
    throw new Error('Missing API session token');
  return { id, token: session.token };
}

async function beginChronicle(session) {
  const { id } = await call(origin, '/api/observations', {
    method: 'POST',
    token: session.token,
    body: { name: 'Mesure de charge locale', mode: 'calendar' },
    status: 201,
  });
  if (!Number.isSafeInteger(id) || id < 1)
    throw new Error('Missing chronicle ID');
  session.observationId = id;
  const path = '/api/observations/protocols';
  const protocol = await call(origin, `${path}/from-observation/${id}`, {
    token: session.token,
  });
  const category = await call(origin, `${path}/item`, {
    method: 'POST',
    token: session.token,
    body: { type: 'category', protocolId: protocol.id, name: 'Activité' },
    status: 201,
  });
  await call(origin, `${path}/item`, {
    method: 'POST',
    token: session.token,
    body: {
      type: 'observable',
      protocolId: protocol.id,
      parentId: category.id,
      name: 'Relevé de charge',
    },
    status: 201,
  });
}

async function writeReading(session, type, name, sequence) {
  const start = performance.now();
  const tempId = `charge-${session.id}-${sequence}`;
  const rows = await call(origin, '/api/observations/readings', {
    method: 'POST',
    token: session.token,
    status: 201,
    body: {
      observationId: session.observationId,
      readings: [{ name, type, dateTime: new Date().toISOString(), tempId }],
    },
  });
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0].tempId !== tempId) {
    throw new Error('Unexpected reading response');
  }
  latencies.push(performance.now() - start);
}

async function record(session, start, end, phaseMs, intervalMs) {
  let sequence = 0;
  await writeReading(session, 'start', 'Début', sequence++);
  let next = start + phaseMs;
  while (next < end) {
    await sleep(Math.max(0, next - performance.now()), undefined, {
      signal: abort.signal,
    });
    await writeReading(session, 'data', 'Relevé de charge', sequence++);
    // Skip missed intervals if a response took longer than the sampling period.
    next += intervalMs;
    while (next < performance.now()) next += intervalMs;
  }
  await sleep(Math.max(0, end - performance.now()), undefined, {
    signal: abort.signal,
  });
  await writeReading(session, 'stop', 'Fin', sequence);
}

async function clean(session) {
  try {
    await call(origin, '/api/users/current', {
      method: 'DELETE',
      token: session.token,
      status: 204,
    });
  } catch (error) {
    reportFailure(session.id, 'cleanup', error);
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      sessions: { type: 'string' },
      'duration-seconds': { type: 'string' },
      'interval-ms': { type: 'string' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(
      'node load.mjs [--sessions 50] [--duration-seconds 600] [--interval-ms 5000]',
    );
    return;
  }

  const count = option(values, 'sessions', 50, 1, 100);
  const durationMs = option(values, 'duration-seconds', 600, 1, 3600) * 1000;
  const intervalMs = option(values, 'interval-ms', 5000, 1000, 60000);
  const startId = randomInt(10000, 100001 - count);
  // Each recording can have one cancellable timer pending on the shared signal.
  setMaxListeners(count, abort.signal);
  const sessions = [];
  console.log(
    `Starting ${count} synthetic sessions for ${
      durationMs / 1000
    }s, one reading per ${intervalMs}ms`,
  );

  try {
    await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const id = startId + i;
        try {
          const session = await connect(id);
          sessions.push(session);
          await beginChronicle(session);
        } catch (error) {
          reportFailure(id, 'setup', error);
        }
      }),
    );

    if (!failures && !abort.signal.aborted) {
      const start = performance.now();
      const progressTimer = setInterval(() => {
        const elapsed = Math.floor((performance.now() - start) / 1000);
        console.log(
          `Recording ${elapsed}s, writes ${latencies.length}, errors ${failures}`,
        );
      }, 60_000);
      try {
        await Promise.all(
          sessions.map(async (session, i) => {
            const phaseMs = (intervalMs * (i + 1)) / count;
            try {
              await record(
                session,
                start,
                start + durationMs,
                phaseMs,
                intervalMs,
              );
            } catch (error) {
              if (!abort.signal.aborted || error.name !== 'AbortError') {
                reportFailure(session.id, 'recording', error);
              }
            }
          }),
        );
      } finally {
        clearInterval(progressTimer);
      }
    }
  } finally {
    await Promise.all(sessions.map(clean));
  }

  latencies.sort((a, b) => a - b);
  const p95 = latencies[Math.ceil(latencies.length * 0.95) - 1];
  const p95Text = p95 === undefined ? 'n/a' : `${p95.toFixed(1)} ms`;
  console.log(
    `Sessions ${sessions.length}/${count}, writes ${latencies.length}, p95 ${p95Text}, errors ${failures}`,
  );
  if (
    abort.signal.aborted ||
    failures ||
    p95 === undefined ||
    p95 >= thresholdMs
  ) {
    process.exitCode = 1;
  }
}

process.once('SIGINT', () => abort.abort());
process.once('SIGTERM', () => abort.abort());
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
