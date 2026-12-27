// Imite un assistant IA : garde le pont ouvert, et le relance s'il s'arrête quand RESPAWN=1.
import { spawn } from 'node:child_process';
const [exe, bridge] = process.argv.slice(2);
function start() {
  const child = spawn(exe, [bridge], { stdio: ['pipe', 'ignore', 'ignore'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', ACTOGRAPH_MCP_KEY: 'x', ACTOGRAPH_MCP_ENDPOINT_FILE: 'none' } });
  child.on('error', () => process.env.RESPAWN && setTimeout(start, 500));
  child.on('exit', () => process.env.RESPAWN && setTimeout(start, 500));
}
start();
setInterval(() => {}, 1000);
