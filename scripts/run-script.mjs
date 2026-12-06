import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const webDir = path.resolve(rootDir, 'web');

const [, , command, ...extraArgs] = process.argv;

function resolveExecutableOrExit(targetPath, label) {
  if (!fs.existsSync(targetPath)) {
    console.error(`[run-script] Missing ${label}: ${targetPath}`);
    process.exit(1);
  }
  return targetPath;
}

function terminateChild(child, signal) {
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
          // Child already exited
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
    // Child already exited
  }
}

function runNodeCommand({ scriptPath, args = [], cwd, env }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [scriptPath, ...args], {
      cwd,
      env,
      stdio: 'inherit',
    });

    const onSigInt = () => terminateChild(child, 'SIGINT');
    const onSigTerm = () => terminateChild(child, 'SIGTERM');

    process.once('SIGINT', onSigInt);
    process.once('SIGTERM', onSigTerm);

    child.on('error', (err) => {
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);
      console.error('[run-script] Failed to spawn child process:', err);
      resolve(1);
    });

    child.on('close', (code, sig) => {
      process.off('SIGINT', onSigInt);
      process.off('SIGTERM', onSigTerm);
      if (typeof code === 'number') {
        resolve(code);
        return;
      }
      if (sig === 'SIGINT') {
        resolve(130);
        return;
      }
      if (sig === 'SIGTERM') {
        resolve(143);
        return;
      }
      resolve(1);
    });
  });
}

async function main() {
  switch (command) {
    case 'dev:backend': {
      const tsxCli = resolveExecutableOrExit(
        path.resolve(rootDir, 'node_modules/tsx/dist/cli.mjs'),
        'tsx CLI',
      );
      const code = await runNodeCommand({
        scriptPath: tsxCli,
        args: ['watch', 'src/server.ts', ...extraArgs],
        cwd: rootDir,
        env: {
          ...process.env,
          PORT: process.env.PORT || '3001',
        },
      });
      process.exit(code);
    }

    case 'dev:frontend': {
      const nextBin = resolveExecutableOrExit(
        path.resolve(webDir, 'node_modules/next/dist/bin/next'),
        'Next.js CLI',
      );
      const nextPort = process.env.PORT || '3000';
      const fastifyInternalUrl = process.env.FASTIFY_INTERNAL_URL || 'http://127.0.0.1:3001';
      const code = await runNodeCommand({
        scriptPath: nextBin,
        args: ['dev', '--port', nextPort, ...extraArgs],
        cwd: webDir,
        env: {
          ...process.env,
          PORT: nextPort,
          FASTIFY_INTERNAL_URL: fastifyInternalUrl,
        },
      });
      process.exit(code);
    }

    case 'start': {
      const serverEntry = resolveExecutableOrExit(
        path.resolve(rootDir, 'dist/server.js'),
        'compiled backend entrypoint (run "npm run build" first)',
      );
      const startPort = process.env.PORT || '3000';
      const code = await runNodeCommand({
        scriptPath: serverEntry,
        args: extraArgs,
        cwd: rootDir,
        env: {
          ...process.env,
          PORT: startPort,
        },
      });
      process.exit(code);
    }

    case 'web:build': {
      const nextBin = resolveExecutableOrExit(
        path.resolve(webDir, 'node_modules/next/dist/bin/next'),
        'Next.js CLI',
      );
      const code = await runNodeCommand({
        scriptPath: nextBin,
        args: ['build', ...extraArgs],
        cwd: webDir,
        env: {
          ...process.env,
          NODE_ENV: 'production',
        },
      });
      process.exit(code);
    }

    case 'web:test-all': {
      const vitestBin = resolveExecutableOrExit(
        path.resolve(webDir, 'node_modules/vitest/vitest.mjs'),
        'Web Vitest CLI',
      );
      const unitCode = await runNodeCommand({
        scriptPath: vitestBin,
        args: ['run', '--exclude', 'src/__tests__/proxy-integration.test.ts', ...extraArgs],
        cwd: webDir,
        env: { ...process.env },
      });
      if (unitCode !== 0) {
        process.exit(unitCode);
      }
      const proxyCode = await runNodeCommand({
        scriptPath: vitestBin,
        args: ['run', 'src/__tests__/proxy-integration.test.ts'],
        cwd: webDir,
        env: { ...process.env },
      });
      process.exit(proxyCode);
    }

    default: {
      console.error(
        `[run-script] Unknown command "${command ?? ''}". Expected one of: dev:backend, dev:frontend, start, web:build, web:test-all`,
      );
      process.exit(1);
    }
  }
}

void main();
