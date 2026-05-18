import JSZip from 'jszip';

export type AdaptCollectionKey =
  | 'course'
  | 'contentObjects'
  | 'articles'
  | 'blocks'
  | 'components';

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonObject
  | JsonValue[];

export interface JsonObject {
  [key: string]: JsonValue;
}

interface PackagePaths {
  config: string;
  course: string;
  contentObjects: string;
  articles: string;
  blocks: string;
  components: string;
}

interface ParseShape {
  items: JsonObject[];
  wasArray: boolean;
}

export interface AdaptPackageData {
  packageName: string;
  languageCode: string;
  zip: JSZip;
  paths: PackagePaths;
  shape: {
    course: ParseShape;
    contentObjects: ParseShape;
    articles: ParseShape;
    blocks: ParseShape;
    components: ParseShape;
  };
  config: JsonObject;
}

export interface MediaValidationIssue {
  collection: AdaptCollectionKey | 'config';
  index: number;
  path: string;
  assetPath: string;
}

export const collectionOrder: AdaptCollectionKey[] = [
  'course',
  'contentObjects',
  'articles',
  'blocks',
  'components',
];

function normalizePath(path: string): string {
  return path.replace(/\\/g, '/');
}

function trimAssetQuery(value: string): string {
  return value.split('?')[0].split('#')[0];
}

function normalizeAssetReferencePath(value: string): string {
  return trimAssetQuery(value.trim())
    .replace(/^\.\//, '')
    .replace(/^\//, '')
    .replace(/\\/g, '/');
}

function isExternalReference(value: string): boolean {
  const trimmed = value.trim();
  return /^(https?:|data:|mailto:|tel:|#|\/\/)/i.test(trimmed);
}

function isHandlebarsTemplate(value: string): boolean {
  return /\{\{[^{}]+\}\}/.test(value);
}

function getLastPathToken(path: string): string {
  const tokens = path.match(/([^[.\]]+)|\[(\d+)\]/g) ?? [];
  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const token = tokens[i];
    if (!token.startsWith('[')) {
      return token.toLowerCase();
    }
  }

  return '';
}

function isMediaReferencePath(path: string): boolean {
  const lowerPath = path.toLowerCase();
  const key = getLastPathToken(path);

  if (/_media\./.test(lowerPath) && /^(src|_source|mp3|mp4|webm|ogg|poster)$/.test(key)) {
    return true;
  }

  if (/_graphic\./.test(lowerPath) && /^(src|large|small|poster)$/.test(key)) {
    return true;
  }

  if (/^(src|_source|mp3|mp4|webm|ogg|poster)$/.test(key)) {
    return true;
  }

  return false;
}

function collectStringFields(
  source: JsonValue,
  parentPath = '',
  depth = 0,
): Array<{ path: string; value: string }> {
  if (depth > 12) {
    return [];
  }

  if (Array.isArray(source)) {
    const items: Array<{ path: string; value: string }> = [];
    source.forEach((value, index) => {
      const path = `${parentPath}[${index}]`;
      if (typeof value === 'string') {
        items.push({ path, value });
        return;
      }

      if (value && typeof value === 'object') {
        items.push(...collectStringFields(value as JsonValue, path, depth + 1));
      }
    });
    return items;
  }

  if (!source || typeof source !== 'object') {
    return [];
  }

  const fields: Array<{ path: string; value: string }> = [];
  Object.entries(source as JsonObject).forEach(([key, value]) => {
    const path = parentPath ? `${parentPath}.${key}` : key;
    if (typeof value === 'string') {
      fields.push({ path, value });
      return;
    }

    if (value && typeof value === 'object') {
      fields.push(...collectStringFields(value as JsonValue, path, depth + 1));
    }
  });

  return fields;
}

function isLocalAssetReference(value: string): boolean {
  if (!value || isExternalReference(value) || isHandlebarsTemplate(value)) {
    return false;
  }

  const normalized = normalizeAssetReferencePath(value);
  return normalized.includes('/assets/');
}

function isJsonObject(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function parseArrayOrObject(raw: string, filePath: string): ParseShape {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Ongeldige JSON in ${filePath}`);
  }

  if (Array.isArray(parsed)) {
    if (!parsed.every((item) => isJsonObject(item))) {
      throw new Error(`${filePath} bevat niet alleen JSON objecten`);
    }
    return { items: parsed, wasArray: true };
  }

  if (isJsonObject(parsed)) {
    return { items: [parsed], wasArray: false };
  }

  throw new Error(`${filePath} moet een object of array van objecten bevatten`);
}

async function readText(zip: JSZip, path: string): Promise<string> {
  const entry = zip.file(path);
  if (!entry) {
    throw new Error(`Bestand ontbreekt in pakket: ${path}`);
  }
  return entry.async('string');
}

function detectLanguageCode(paths: string[]): string {
  const regex = /^course\/([^/]+)\/course\.json$/;
  const match = paths
    .map((path) => normalizePath(path))
    .map((path) => path.match(regex))
    .find((result) => result?.[1]);

  if (!match || !match[1]) {
    throw new Error('Geen Adapt taalmap gevonden (verwacht course/<taal>/course.json)');
  }

  return match[1];
}

export async function parseAdaptPackage(file: File): Promise<AdaptPackageData> {
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  const allPaths = Object.keys(zip.files);

  const languageCode = detectLanguageCode(allPaths);
  const langPrefix = `course/${languageCode}`;

  const paths: PackagePaths = {
    config: 'course/config.json',
    course: `${langPrefix}/course.json`,
    contentObjects: `${langPrefix}/contentObjects.json`,
    articles: `${langPrefix}/articles.json`,
    blocks: `${langPrefix}/blocks.json`,
    components: `${langPrefix}/components.json`,
  };

  const configRaw = await readText(zip, paths.config);
  let configParsed: unknown;
  try {
    configParsed = JSON.parse(configRaw);
  } catch {
    throw new Error(`Ongeldige JSON in ${paths.config}`);
  }

  if (!isJsonObject(configParsed)) {
    throw new Error(`${paths.config} moet een JSON object bevatten`);
  }

  const courseShape = parseArrayOrObject(await readText(zip, paths.course), paths.course);
  const contentObjectsShape = parseArrayOrObject(
    await readText(zip, paths.contentObjects),
    paths.contentObjects,
  );
  const articlesShape = parseArrayOrObject(await readText(zip, paths.articles), paths.articles);
  const blocksShape = parseArrayOrObject(await readText(zip, paths.blocks), paths.blocks);
  const componentsShape = parseArrayOrObject(
    await readText(zip, paths.components),
    paths.components,
  );

  return {
    packageName: file.name,
    languageCode,
    zip,
    paths,
    config: configParsed,
    shape: {
      course: courseShape,
      contentObjects: contentObjectsShape,
      articles: articlesShape,
      blocks: blocksShape,
      components: componentsShape,
    },
  };
}

function shapeToJson(shape: ParseShape): JsonObject | JsonObject[] {
  return shape.wasArray ? shape.items : shape.items[0] ?? {};
}

export async function serializeAdaptPackage(pkg: AdaptPackageData): Promise<Blob> {
  const zipClone = await JSZip.loadAsync(await pkg.zip.generateAsync({ type: 'uint8array' }));

  zipClone.file(pkg.paths.config, JSON.stringify(pkg.config, null, 2));
  zipClone.file(pkg.paths.course, JSON.stringify(shapeToJson(pkg.shape.course), null, 2));
  zipClone.file(
    pkg.paths.contentObjects,
    JSON.stringify(shapeToJson(pkg.shape.contentObjects), null, 2),
  );
  zipClone.file(pkg.paths.articles, JSON.stringify(shapeToJson(pkg.shape.articles), null, 2));
  zipClone.file(pkg.paths.blocks, JSON.stringify(shapeToJson(pkg.shape.blocks), null, 2));
  zipClone.file(pkg.paths.components, JSON.stringify(shapeToJson(pkg.shape.components), null, 2));

  return zipClone.generateAsync({ type: 'blob' });
}

export async function addAssetToZip(
  zip: JSZip,
  file: File,
  targetPath: string,
): Promise<JSZip> {
  const zipClone = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }));
  zipClone.file(normalizePath(targetPath), await file.arrayBuffer());
  return zipClone;
}

export function validatePackageMediaReferences(pkg: AdaptPackageData): MediaValidationIssue[] {
  const zipEntries = new Set(
    Object.keys(pkg.zip.files)
      .map((path) => normalizePath(path))
      .map((path) => path.replace(/^\//, '')),
  );

  const issues: MediaValidationIssue[] = [];

  const configCandidates = collectStringFields(pkg.config);
  configCandidates.forEach(({ path, value }) => {
    if (!isMediaReferencePath(path) || !isLocalAssetReference(value)) {
      return;
    }

    const assetPath = normalizeAssetReferencePath(value);
    if (!zipEntries.has(assetPath)) {
      issues.push({
        collection: 'config',
        index: -1,
        path,
        assetPath,
      });
    }
  });

  collectionOrder.forEach((collection) => {
    const items = pkg.shape[collection].items;
    items.forEach((item, index) => {
      const candidates = collectStringFields(item);
      candidates.forEach(({ path, value }) => {
        if (!isMediaReferencePath(path) || !isLocalAssetReference(value)) {
          return;
        }

        const assetPath = normalizeAssetReferencePath(value);
        if (!zipEntries.has(assetPath)) {
          issues.push({
            collection,
            index,
            path,
            assetPath,
          });
        }
      });
    });
  });

  return issues;
}

export function getCollectionItems(
  pkg: AdaptPackageData,
  collection: AdaptCollectionKey,
): JsonObject[] {
  return pkg.shape[collection].items;
}

export function updateCollectionItem(
  pkg: AdaptPackageData,
  collection: AdaptCollectionKey,
  index: number,
  updatedItem: JsonObject,
): AdaptPackageData {
  const nextItems = [...pkg.shape[collection].items];
  nextItems[index] = updatedItem;

  return {
    ...pkg,
    shape: {
      ...pkg.shape,
      [collection]: {
        ...pkg.shape[collection],
        items: nextItems,
      },
    },
  };
}

export function withZip(pkg: AdaptPackageData, zip: JSZip): AdaptPackageData {
  return {
    ...pkg,
    zip,
  };
}

/**
 * Writes a primitive value (string, boolean, or number) at the given dot/bracket
 * path inside a JSON object. Creates intermediate objects as needed.
 * Returns false if the path is empty or the target container is not an object.
 */
export function writeFieldAtPath(
  record: JsonObject,
  path: string,
  value: string | boolean | number,
): boolean {
  if (!path) {
    return false;
  }

  // Split path into tokens, e.g. "_pageLevelProgress._isEnabled" → ["_pageLevelProgress", "_isEnabled"]
  const tokens = path.match(/([^.[]+)|\[(\d+)\]/g);
  if (!tokens || tokens.length === 0) {
    return false;
  }

  let current: JsonValue = record;

  for (let i = 0; i < tokens.length - 1; i += 1) {
    const token = tokens[i];
    const isIndex = /^\[?\d+\]?$/.test(token);
    const key = isIndex ? parseInt(token.replace(/[[\]]/g, ''), 10) : token;

    if (current === null || typeof current !== 'object') {
      return false;
    }

    if (Array.isArray(current)) {
      if (typeof key !== 'number') {
        return false;
      }
      const next = current[key];
      if (next === undefined || next === null) {
        current[key] = {};
        current = current[key] as JsonValue;
      } else {
        current = next;
      }
    } else {
      const obj = current as JsonObject;
      const strKey = String(key);
      if (obj[strKey] === undefined || obj[strKey] === null) {
        obj[strKey] = {};
      }
      current = obj[strKey];
    }
  }

  const lastToken = tokens[tokens.length - 1];
  const isLastIndex = /^\[?\d+\]?$/.test(lastToken);
  const lastKey = isLastIndex
    ? parseInt(lastToken.replace(/[[\]]/g, ''), 10)
    : lastToken;

  if (current === null || typeof current !== 'object') {
    return false;
  }

  if (Array.isArray(current)) {
    if (typeof lastKey !== 'number') {
      return false;
    }
    current[lastKey] = value;
  } else {
    (current as JsonObject)[String(lastKey)] = value;
  }

  return true;
}
