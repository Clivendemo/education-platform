import fs from 'node:fs';
import { spawn, execSync, ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const webDir = path.resolve(rootDir, 'web');

const FASTIFY_PORT = process.env.FASTIFY_PORT || '3001';
const NEXT_PORT = process.env.NEXT_PORT || '3000';
const FASTIFY_INTERNAL_URL =
  process.env.FASTIFY_INTERNAL_URL || `http://127.0.0.1:${FASTIFY_PORT}`;

console.log('='.repeat(64));
console.log('  ElimuPin Unified Dev Runner for AI Studio Preview');
console.log(`  - Fastify Backend:  http://127.0.0.1:${FASTIFY_PORT}`);
console.log(`  - Next.js Frontend: http://localhost:${NEXT_PORT} (Serving AI Studio Preview)`);
console.log(`  - API Proxy Target: ${FASTIFY_INTERNAL_URL}`);
console.log('='.repeat(64));

const children: ChildProcess[] = [];
let isShuttingDown = false;

function pipeOutput(child: ChildProcess, prefix: string, color: string) {
  const reset = '\x1b[0m';
  child.stdout?.on('data', (data: Buffer) => {
    const lines = data.toString().trimEnd().split('\n');
    for (const line of lines) {
      if (line.trim()) {
        console.log(`${color}${prefix}${reset} ${line}`);
      }
    }
  });

  child.stderr?.on('data', (data: Buffer) => {
    const lines = data.toString().trimEnd().split('\n');
    for (const line of lines) {
      if (line.trim()) {
        console.error(`${color}${prefix}${reset} ${line}`);
      }
    }
  });
}

function killChildTree(child: ChildProcess, signal: NodeJS.Signals) {
  if (!child || child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return;
  }

  if (process.platform === 'win32') {
    try {
      const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
      killer.on('error', () => {
        try {
          child.kill(signal);
        } catch {
          // Ignore kill errors during teardown
        }
      });
    } catch {
      // Ignore teardown errors
    }
    return;
  }

  try {
    child.kill(signal);
  } catch {
    // Ignore kill errors during teardown
  }
}

function cleanup(signal?: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`\n[dev-runner] Received ${signal || 'exit'}, shutting down children...`);

  for (const child of children) {
    killChildTree(child, 'SIGTERM');
  }

  // Force kill fallback after 3 seconds
  setTimeout(() => {
    for (const child of children) {
      killChildTree(child, 'SIGKILL');
    }
    process.exit(0);
  }, 3000).unref();
}

process.on('SIGINT', () => cleanup('SIGINT'));
process.on('SIGTERM', () => cleanup('SIGTERM'));

// 1. Launch Fastify backend on port 3001
const fastifyEnv = {
  ...process.env,
  PORT: FASTIFY_PORT,
  HOST: '0.0.0.0',
};

const fastifyProcess = spawn(
  process.execPath,
  [path.resolve(rootDir, 'node_modules/tsx/dist/cli.mjs'), 'watch', 'src/server.ts'],
  {
    cwd: rootDir,
    env: fastifyEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  }
);
children.push(fastifyProcess);
pipeOutput(fastifyProcess, '[Fastify:3001]', '\x1b[36m');

fastifyProcess.on('exit', (code, sig) => {
  if (!isShuttingDown) {
    console.error(`[Fastify:3001] exited with code ${code} / signal ${sig}`);
    cleanup();
  }
});

// 2. Launch Next.js frontend on port 3000
const nextBin = path.resolve(webDir, 'node_modules/next/dist/bin/next');
if (!fs.existsSync(nextBin)) {
  console.log('[dev-runner] Next.js binary not found in web/node_modules. Auto-installing in /web...');
  try {
    execSync('npm install', { cwd: webDir, stdio: 'inherit' });
  } catch (err) {
    console.error('[dev-runner] Failed to auto-install web dependencies:', err);
  }
}

const nextEnv = {
  ...process.env,
  PORT: NEXT_PORT,
  FASTIFY_INTERNAL_URL,
};

const nextProcess = spawn(
  process.execPath,
  [nextBin, 'dev', '--port', NEXT_PORT],
  {
    cwd: webDir,
    env: nextEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  }
);
children.push(nextProcess);
pipeOutput(nextProcess, '[Next.js:3000]', '\x1b[35m');

nextProcess.on('exit', (code, sig) => {
  if (!isShuttingDown) {
    console.error(`[Next.js:3000] exited with code ${code} / signal ${sig}`);
    cleanup();
  }
});
