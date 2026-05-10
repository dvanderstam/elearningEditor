import fs from 'node:fs/promises';
import path from 'node:path';
import JSZip from 'jszip';

const rootDir = path.resolve(process.cwd(), '..');
const sampleDir = path.join(rootDir, 'examples voor analyse');

const requiredFilesTemplate = [
  'course/config.json',
  'course/{lang}/course.json',
  'course/{lang}/contentObjects.json',
  'course/{lang}/articles.json',
  'course/{lang}/blocks.json',
  'course/{lang}/components.json',
];

function detectLanguageCode(paths) {
  const regex = /^course\/([^/]+)\/course\.json$/;
  for (const filePath of paths) {
    const match = filePath.match(regex);
    if (match?.[1]) {
      return match[1];
    }
  }
  return null;
}

async function validateZip(zipPath) {
  const fileBuffer = await fs.readFile(zipPath);
  const zip = await JSZip.loadAsync(fileBuffer);
  const allPaths = Object.keys(zip.files).map((entry) => entry.replace(/\\/g, '/'));

  const languageCode = detectLanguageCode(allPaths);
  if (!languageCode) {
    return {
      fileName: path.basename(zipPath),
      ok: false,
      issues: ['Geen taalmap gevonden (course/<taal>/course.json)'],
    };
  }

  const requiredFiles = requiredFilesTemplate.map((entry) =>
    entry.replace('{lang}', languageCode),
  );

  const missing = requiredFiles.filter((requiredPath) => !zip.file(requiredPath));
  const issues = [...missing.map((missingPath) => `Ontbreekt: ${missingPath}`)];

  for (const requiredPath of requiredFiles) {
    const entry = zip.file(requiredPath);
    if (!entry) {
      continue;
    }

    try {
      const text = await entry.async('string');
      JSON.parse(text);
    } catch {
      issues.push(`Ongeldige JSON: ${requiredPath}`);
    }
  }

  return {
    fileName: path.basename(zipPath),
    ok: issues.length === 0,
    languageCode,
    issues,
  };
}

async function main() {
  const entries = await fs.readdir(sampleDir, { withFileTypes: true });
  const zipFiles = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
    .map((entry) => path.join(sampleDir, entry.name));

  if (zipFiles.length === 0) {
    console.error('Geen zip bestanden gevonden in examples voor analyse.');
    process.exitCode = 1;
    return;
  }

  const results = await Promise.all(zipFiles.map((zipPath) => validateZip(zipPath)));

  console.log('Sample pakket validatie');
  console.log('=======================');

  let failures = 0;
  for (const result of results) {
    if (result.ok) {
      console.log(`OK   ${result.fileName} (taal: ${result.languageCode})`);
      continue;
    }

    failures += 1;
    console.log(`FAIL ${result.fileName}`);
    result.issues.forEach((issue) => {
      console.log(`  - ${issue}`);
    });
  }

  console.log('-----------------------');
  console.log(`Totaal: ${results.length}, Fouten: ${failures}`);

  if (failures > 0) {
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('Validatiecrash:', error);
  process.exitCode = 1;
});
