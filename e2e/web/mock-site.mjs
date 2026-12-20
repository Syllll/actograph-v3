// Fixture for the local Compose stack only. Never copy it into a release image.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

const origin = process.env.WEB_ORIGIN || 'http://127.0.0.1:18481';
const tokens = new Map();
createServer(async (req, res) => {
  const reply = (code, value) => {
    res.writeHead(code, {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    }).end(JSON.stringify(value));
  };
  if (req.method === 'OPTIONS') return reply(204);
  if (req.url === '/auth/login' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 4096) return reply(413);
    }
    let body;
    try { body = JSON.parse(raw); } catch { return reply(400); }
    const match = /^student([1-9][0-9]{0,7})@example\.test$/.exec(body?.username);
    if (!match || body.password !== 'Test-Local-2026') return reply(401, {});
    const token = randomBytes(32).toString('hex');
    tokens.set(token, Number(match[1]));
    if (tokens.size > 2000) tokens.delete(tokens.keys().next().value);
    return reply(200, { token });
  }
  if (req.url === '/licenses/web-access' && req.method === 'GET') {
    const userId = tokens.get(req.headers.authorization?.replace(/^Bearer /, ''));
    if (!userId) return reply(401, {});
    if (userId === 904) return reply(503, {});
    return reply(200, {
      userId, professionalUntil: [3, 9033].includes(userId) ? Date.now() + 86_400_000 : null,
    });
  }
  if (req.url === '/users/current' && req.method === 'GET') {
    const id = tokens.get(req.headers.authorization?.replace(/^Bearer /, ''));
    return id ? reply(200, { id, firstname: 'Camille', lastname: 'Test ' + id }) : reply(401, {});
  }
  reply(404, {});
}).listen(Number(process.env.MOCK_PORT || 3801), process.env.MOCK_BIND || '127.0.0.1');
