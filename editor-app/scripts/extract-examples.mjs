import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import JSZip from 'jszip';

const appRoot = process.cwd();
const projectRoot = path.resolve(appRoot, '..');
const sourceDir = path.join(projectRoot, 'examples voor analyse');
const outputRoot = path.join(appRoot, 'public', 'packages');
const execFileAsync = promisify(execFile);

function escapePowerShellLiteral(value) {
  return value.replaceAll("'", "''");
}

async function removePathIfPossible(targetPath) {
  try {
    await fs.rm(targetPath, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 250,
    });
    return true;
  } catch {
    return false;
  }
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

async function prepareOutputRoot() {
  await fs.mkdir(outputRoot, { recursive: true });

  const manifestPath = path.join(outputRoot, 'manifest.json');
  const manifestRemoved = await removePathIfPossible(manifestPath);

  if (!manifestRemoved) {
    console.warn('Waarschuwing: bestaand manifest kon niet worden verwijderd en wordt overschreven als dat lukt.');
  }
}

async function writeZipToFolder(zipFilePath, targetDir) {
  if (process.platform === 'win32') {
    const command = `Expand-Archive -LiteralPath '${escapePowerShellLiteral(zipFilePath)}' -DestinationPath '${escapePowerShellLiteral(targetDir)}' -Force`;

    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        command,
      ],
      {
        cwd: appRoot,
        windowsHide: true,
      },
    );
    return;
  }

  const buffer = await fs.readFile(zipFilePath);
  const zip = await JSZip.loadAsync(buffer);

  const entries = Object.values(zip.files);

  for (const entry of entries) {
    const relativePath = entry.name.replace(/\\/g, '/');
    const absolutePath = path.join(targetDir, relativePath);

    if (entry.dir) {
      await fs.mkdir(absolutePath, { recursive: true });
      continue;
    }

    await fs.mkdir(path.dirname(absolutePath), { recursive: true });
    const fileContent = await entry.async('nodebuffer');
    await fs.writeFile(absolutePath, fileContent);
  }
}

async function main() {
  const dirEntries = await fs.readdir(sourceDir, { withFileTypes: true });
  const zipFiles = dirEntries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  if (zipFiles.length === 0) {
    console.error('Geen zip-bestanden gevonden in examples voor analyse.');
    process.exitCode = 1;
    return;
  }

  await prepareOutputRoot();

  const usedSlugs = new Set();
  const manifest = [];

  for (const zipFileName of zipFiles) {
    const sourcePath = path.join(sourceDir, zipFileName);
    const baseSlug = slugify(zipFileName);
    let slug = baseSlug || 'pakket';
    let index = 2;

    while (usedSlugs.has(slug)) {
      slug = `${baseSlug}-${index}`;
      index += 1;
    }

    let manifestSlug = slug;
    let packageDir = path.join(outputRoot, manifestSlug);
    const packageDirWasCleaned = await removePathIfPossible(packageDir);

    if (!packageDirWasCleaned) {
      console.warn(`Waarschuwing: pakketmap kon niet volledig worden opgeschoond: ${manifestSlug}`);

      let fallbackSlug = `${slug}-active`;
      let fallbackIndex = 2;

      while (usedSlugs.has(fallbackSlug)) {
        fallbackSlug = `${slug}-active-${fallbackIndex}`;
        fallbackIndex += 1;
      }

      manifestSlug = fallbackSlug;
      packageDir = path.join(outputRoot, manifestSlug);
      await removePathIfPossible(packageDir);
    }

    usedSlugs.add(manifestSlug);

    const stagingDir = path.join(outputRoot, `${manifestSlug}.__staging`);

    await removePathIfPossible(stagingDir);
    await fs.mkdir(stagingDir, { recursive: true });
    await writeZipToFolder(sourcePath, stagingDir);

    await fs.mkdir(packageDir, { recursive: true });
    await fs.cp(stagingDir, packageDir, { recursive: true, force: true });
    await removePathIfPossible(stagingDir);

    manifest.push({
      name: zipFileName,
      slug: manifestSlug,
      indexPath: `/packages/${manifestSlug}/index.html`,
    });
  }

  await fs.writeFile(
    path.join(outputRoot, 'manifest.json'),
    `${JSON.stringify({ packages: manifest }, null, 2)}\n`,
    'utf8',
  );

  console.log(`Klaar: ${manifest.length} pakketten uitgepakt naar public/packages.`);
}

main().catch((error) => {
  console.error('Fout bij uitpakken voorbeelden:', error);
  process.exitCode = 1;
});
