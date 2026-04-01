/**
 * Usage examples — not shipped in production build.
 * Run:  npx ts-node src/example.ts
 */
import { Pm2Manager } from './Pm2Manager';
import type { ProcessEventData } from './types';

async function main(): Promise<void> {
  // Singleton — safe to import anywhere in your app
  const pm = Pm2Manager.getInstance({
    pm2Home: `${process.env.HOME}/.pm2`,   // no sudo needed
    autoReconnect: true,
    maxReconnectAttempts: 5,
  });

  // ── Connect (daemon survives this process dying) ────────────────────────────
  await pm.connect();

  // ── Start a process WITH auto-restart ──────────────────────────────────────
  await pm.start({
    name: 'api-server',
    script: './dist/server.js',
    instances: 2,
    execMode: 'cluster',
    autorestart: true,
    maxRestarts: 10,
    minUptime: 3_000,
    restartDelay: 500,
    maxMemoryRestart: '512M',
    logDateFormat: 'YYYY-MM-DD HH:mm:ss Z',
    mergeLog: true,
    env: { NODE_ENV: 'production', PORT: '3000' },
  });

  // ── Start a process WITHOUT auto-restart (one-shot job) ───────────────────
  await pm.start({
    name: 'migration',
    script: './dist/migrate.js',
    autorestart: false,
    maxRestarts: 0,
  });

  // ── Inspect ───────────────────────────────────────────────────────────────
  const processes = await pm.list();
  console.log('All processes:', processes);

  const info = await pm.describe('api-server');
  console.log('api-server:', info);

  // ── CPU / Memory metrics on demand ────────────────────────────────────────
  const allMetrics = await pm.metrics();             // all processes
  const serverMetrics = await pm.metrics('api-server'); // single process
  console.log('Metrics:', allMetrics, serverMetrics);

  // ── Lifecycle ─────────────────────────────────────────────────────────────
  await pm.restart('api-server');   // hard restart
  await pm.reload('api-server');    // graceful reload (cluster mode, 0-downtime)
  await pm.stop('migration');
  await pm.delete('migration');

  // ── Event bus ─────────────────────────────────────────────────────────────
  await pm.startEventBus();

  pm.on('process:event', (e: ProcessEventData) => {
    console.log(`[${e.type}] ${e.process.name} → ${e.process.status}`);
  });

  pm.on('log:out', (e: ProcessEventData) => {
    process.stdout.write(`[${e.process.name}] ${e.data}\n`);
  });

  pm.on('log:err', (e: ProcessEventData) => {
    process.stderr.write(`[${e.process.name}] ${e.data}\n`);
  });

  pm.on('reconnect', () => console.warn('Reconnected to pm2 daemon'));
  pm.on('error', (err) => console.error('pm2 manager error:', err));

  // ── Log rotation (installs pm2-logrotate module, no sudo) ─────────────────
  await pm.configureLogRotation({
    maxSize: '20M',
    retain: 14,
    compress: true,
    rotateInterval: '0 0 * * *', // daily at midnight
  });

  // ── Flush logs ────────────────────────────────────────────────────────────
  await pm.flush('api-server'); // single process
  await pm.flush();             // all processes

  // ── Disconnect client (daemon + processes keep running) ───────────────────
  await pm.disconnect();
}

main().catch(console.error);
