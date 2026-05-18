import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';

const appRoot = process.cwd();
const staleCacheDir = path.join(appRoot, 'node_modules', '.vite');

async function removeStaleCache() {
  try {
    await fs.rm(staleCacheDir, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 250,
    });
  } catch {
    // Best effort: a locked cache should not prevent the dev server from trying the safe cache dir.
  }
}

async function main() {
  await removeStaleCache();

  process.env.VITE_CACHE_DIR ||= '.vite-cache';

  const forwardedArgs = process.argv.slice(2);
  const viteArgs =
    forwardedArgs.length === 1 && !forwardedArgs[0].startsWith('-')
      ? ['--host', forwardedArgs[0]]
      : forwardedArgs;

  const viteBin = path.join(appRoot, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [viteBin, ...viteArgs], {
    cwd: appRoot,
    env: process.env,
    stdio: 'inherit',
  });

  child.on('exit', (code) => {
    process.exit(code ?? 0);
  });

  child.on('error', (error) => {
    console.error('Fout bij starten van de dev-server:', error);
    process.exit(1);
  });
}

main();