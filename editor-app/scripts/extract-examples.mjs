import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

const appRoot = process.cwd();
const projectRoot = path.resolve(appRoot, '..');
const sourceDir = path.join(projectRoot, 'examples voor analyse');
const outputRoot = path.join(appRoot, 'public', 'packages');

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

async function cleanOutputRoot() {
  try {
    await fs.rm(outputRoot, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 250,
    });
  } catch (error) {
    console.warn('Waarschuwing: output-map kon niet volledig worden opgeschoond.', error);
  }
  await fs.mkdir(outputRoot, { recursive: true });
}

async function writeZipToFolder(zipFilePath, targetDir) {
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

  await cleanOutputRoot();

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
    usedSlugs.add(slug);

    const packageDir = path.join(outputRoot, slug);
    await fs.mkdir(packageDir, { recursive: true });
    await writeZipToFolder(sourcePath, packageDir);

    manifest.push({
      name: zipFileName,
      slug,
      indexPath: `/packages/${slug}/index.html`,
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
