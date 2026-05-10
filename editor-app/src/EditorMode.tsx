import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Editor as TinyMceEditor } from '@tinymce/tinymce-react';
import {
  addAssetToZip,
  collectionOrder,
  getCollectionItems,
  parseAdaptPackage,
  serializeAdaptPackage,
  updateCollectionItem,
  validatePackageMediaReferences,
  withZip,
  type AdaptCollectionKey,
  type AdaptPackageData,
  type JsonObject,
  type JsonValue,
} from './lib/adaptPackage';
import { getValueByPath, setValueByPath, splitPath } from './lib/pathUtils';
import type { PackageEntry } from './App';

interface EditorModeProps {
  selectedPackage: PackageEntry | null;
  sessionToken: number;
  onBackToViewer: () => void;
}

interface EditorNode {
  id: string;
  collection: AdaptCollectionKey;
  index: number;
  label: string;
  recordId: string | null;
  parentId: string | null;
}

interface FilteredBlockBranch {
  blockNode: EditorNode;
  components: EditorNode[];
}

interface FilteredArticleBranch {
  articleNode: EditorNode;
  blocks: FilteredBlockBranch[];
}

interface PersistedCollectionShape {
  items: JsonObject[];
  wasArray: boolean;
}

interface PersistedDraftData {
  version: number;
  config: JsonObject;
  shape: {
    course: PersistedCollectionShape;
    contentObjects: PersistedCollectionShape;
    articles: PersistedCollectionShape;
    blocks: PersistedCollectionShape;
    components: PersistedCollectionShape;
  };
}

type SelectionTrigger =
  | 'preview-pointerdown'
  | 'preview-click'
  | 'preview-dblclick'
  | 'inline-commit'
  | 'unknown';

type WorkspaceMode = 'split' | 'inline';

const workspaceModeStorageKey = 'elearning-editor.workspace-mode';
const splitRatioStorageKey = 'elearning-editor.split-ratio';
const draftStoragePrefix = 'elearning-editor.draft';
const defaultSplitRatio = 62;
const minSplitRatio = 45;
const maxSplitRatio = 78;

const collectionLabels: Record<AdaptCollectionKey, string> = {
  course: 'Course',
  contentObjects: 'Pagina\'s',
  articles: 'Artikelen',
  blocks: 'Blocks',
  components: 'Componenten',
};

const editableFieldNameMatcher = /title|displaytitle|subtitle|pagebody|body|instruction|text|question|feedback|src|alt|label|caption|description|placeholder|ariaquestion|ariascalename|labelstart|labelend|scalestepprefix|scalestepsuffix|buttontext|correctness/i;
const blockedLeafFieldMatcher = /^(_id|_type|_component|_parentid|_trackingid|_layout|_classes|_htmlclasses|_arialevel|_attempts|_questionweight|_recordinteraction|_scalestart|_scaleend|_scalestep|_correctanswer|_correctrange|_percentinviewvertical|_animationname|_animationdelay|_animationrepetition|_animationspeed)$/i;
const blockedBranchMatcher = /^(_onscreen|_tutor|_mentor|_assessment|_pagelevelprogress|_randomisation|_banks|_questions)$/i;
const mediaAssetKeyMatcher = /^(src|_source|mp3|mp4|webm|ogg|poster|large|small)$/i;
const tinyMceApiKey = 's9vlz3mgz08edycbn88shrxgd1912w4a6cru2m0920e29b10';

function stripExtension(fileName: string): string {
  return fileName.replace(/\.[^/.]+$/, '');
}

function buildCloneName(fileName: string): string {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, '0'),
    String(now.getDate()).padStart(2, '0'),
    String(now.getHours()).padStart(2, '0'),
    String(now.getMinutes()).padStart(2, '0'),
  ].join('');
  return `${stripExtension(fileName)}-clone-${stamp}.zip`;
}

function getNodeLabel(item: JsonObject, fallback: string): string {
  const candidates = [item.displayTitle, item.title, item._type, item._component, item._id];
  const label = candidates.find((value) => typeof value === 'string' && value.trim().length > 0);
  return typeof label === 'string' ? label : fallback;
}

function getRecordId(item: JsonObject): string | null {
  return typeof item._id === 'string' && item._id.trim().length > 0 ? item._id : null;
}

function getParentId(item: JsonObject): string | null {
  return typeof item._parentId === 'string' && item._parentId.trim().length > 0
    ? item._parentId
    : null;
}

function matchesNodeFilter(node: EditorNode, filterQuery: string): boolean {
  if (!filterQuery) {
    return true;
  }

  const haystack = normalizeForMatch(`${node.label} ${node.recordId ?? ''}`);
  return haystack.includes(filterQuery);
}

function buildNodes(pkg: AdaptPackageData | null): EditorNode[] {
  if (!pkg) {
    return [];
  }

  const nodes: EditorNode[] = [];
  for (const collection of collectionOrder) {
    const items = getCollectionItems(pkg, collection);
    items.forEach((item, index) => {
      nodes.push({
        id: `${collection}:${index}`,
        collection,
        index,
        label: getNodeLabel(item, `${collectionLabels[collection]} ${index + 1}`),
        recordId: getRecordId(item),
        parentId: getParentId(item),
      });
    });
  }

  return nodes;
}

function parsePath(path: string): Array<string | number> {
  return splitPath(path);
}

function getPathValue(source: JsonValue, path: string): JsonValue | undefined {
  return getValueByPath(source, path);
}

function setPathValue(source: JsonObject, path: string, value: string): void {
  setValueByPath(source, path, value);
}

function shouldTraverseBranch(key: string): boolean {
  const lower = key.toLowerCase();

  if (lower === '_id' || lower.startsWith('_is') || lower.startsWith('_can') || lower.startsWith('_should')) {
    return false;
  }

  if (blockedBranchMatcher.test(lower)) {
    return false;
  }

  return true;
}

function isEditableStringPath(path: string, key: string): boolean {
  const lowerKey = key.toLowerCase();
  const lowerPath = path.toLowerCase();

  if (blockedLeafFieldMatcher.test(lowerKey)) {
    return false;
  }

  if (editableFieldNameMatcher.test(lowerKey) || editableFieldNameMatcher.test(lowerPath)) {
    return true;
  }

  if (lowerPath.includes('_items[') && !lowerKey.startsWith('_')) {
    return true;
  }

  if (lowerPath.includes('_feedback') || lowerPath.includes('_graphic')) {
    return true;
  }

  if (lowerPath.includes('_buttons') && /buttontext|arialabel|text/i.test(lowerKey)) {
    return true;
  }

  return false;
}

function collectEditableStringFields(source: JsonValue, parentPath = '', depth = 0): string[] {
  if (depth > 8) {
    return [];
  }

  if (Array.isArray(source)) {
    const fields: string[] = [];
    source.forEach((value, index) => {
      const path = `${parentPath}[${index}]`;

      if (typeof value === 'string') {
        const key = String(parsePath(parentPath).slice(-1)[0] ?? '');
        if (isEditableStringPath(path, key || parentPath)) {
          fields.push(path);
        }
        return;
      }

      if (value && typeof value === 'object') {
        fields.push(...collectEditableStringFields(value as JsonValue, path, depth + 1));
      }
    });

    return Array.from(new Set(fields));
  }

  if (!source || typeof source !== 'object') {
    return [];
  }

  const fields: string[] = [];

  Object.entries(source as JsonObject).forEach(([key, value]) => {
    const path = parentPath ? `${parentPath}.${key}` : key;

    if (typeof value === 'string') {
      if (isEditableStringPath(path, key)) {
        fields.push(path);
      }
      return;
    }

    if (value && typeof value === 'object' && shouldTraverseBranch(key)) {
      fields.push(...collectEditableStringFields(value as JsonValue, path, depth + 1));
    }
  });

  return Array.from(new Set(fields));
}

function getHtmlText(value: JsonValue | undefined): string {
  return typeof value === 'string' ? value : '';
}

function stripHtml(value: string): string {
  const element = document.createElement('div');
  element.innerHTML = value;
  return element.textContent ?? '';
}

function replaceTextNodes(root: Node, oldText: string, newText: string): void {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const matches: Text[] = [];

  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    if (node.nodeValue?.includes(oldText)) {
      matches.push(node);
    }
  }

  matches.forEach((node) => {
    node.nodeValue = (node.nodeValue ?? '').split(oldText).join(newText);
  });
}

function getLastPathKey(path: string): string {
  const steps = parsePath(path);
  for (let i = steps.length - 1; i >= 0; i -= 1) {
    if (typeof steps[i] === 'string') {
      return String(steps[i]).toLowerCase();
    }
  }

  return '';
}

function isMediaAssetFieldPath(path: string): boolean {
  const key = getLastPathKey(path);
  if (mediaAssetKeyMatcher.test(key)) {
    return true;
  }

  const normalized = path.toLowerCase();
  return normalized.includes('_media.') || normalized.includes('_graphic.');
}

function isExternalResourcePath(value: string): boolean {
  return /^(https?:|data:|mailto:|tel:|#|\/\/)/i.test(value.trim());
}

function sanitizeAssetFileName(fileName: string): string {
  const safeName = fileName
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');

  return safeName.length > 0 ? safeName : `asset-${Date.now()}`;
}

function normalizeAssetPath(value: string): string {
  return value
    .trim()
    .split('?')[0]
    .split('#')[0]
    .replace(/^\.\//, '')
    .replace(/^\//, '')
    .replace(/\\/g, '/');
}

function buildTargetAssetPath(
  currentValue: string,
  languageCode: string,
  fileName: string,
): string {
  const normalizedCurrent = normalizeAssetPath(currentValue);
  const isLocalAssetPath =
    normalizedCurrent.includes('/assets/')
    && !isExternalResourcePath(normalizedCurrent)
    && !/\{\{[^{}]+\}\}/.test(normalizedCurrent);

  if (isLocalAssetPath) {
    return normalizedCurrent;
  }

  return `course/${languageCode}/assets/${Date.now()}-${sanitizeAssetFileName(fileName)}`;
}

function parseVimeoUrlInput(rawValue: string): URL {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    throw new Error('Vimeo URL mag niet leeg zijn.');
  }

  const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(normalized);
  if (!/vimeo\.com$/i.test(parsed.hostname) && !/player\.vimeo\.com$/i.test(parsed.hostname)) {
    throw new Error('Voer een geldige Vimeo URL in.');
  }

  return parsed;
}

function shouldApplyDraftFieldToPreview(fieldPath: string, value: string): boolean {
  const normalizedPath = fieldPath.toLowerCase();
  const visibleFieldKey = getLastPathKey(normalizedPath);
  const visibleKeys = new Set([
    'title',
    'displaytitle',
    'subtitle',
    'pagebody',
    'body',
    'instruction',
    'text',
    'question',
    'feedback',
    'description',
    'placeholder',
    'label',
    'labelstart',
    'labelend',
    'buttontext',
    'caption',
    'src',
    'alt',
  ]);

  if (!visibleKeys.has(visibleFieldKey)) {
    return false;
  }

  // Skip raw handlebars templates to avoid showing unresolved placeholders in the preview.
  if (/\{\{[^{}]+\}\}/.test(value)) {
    return false;
  }

  // Avoid settings/meta branches like _tutor/_buttons/etc. while still allowing common content containers.
  const steps = parsePath(normalizedPath).filter((step): step is string => typeof step === 'string');
  const allowedUnderscoreBranches = new Set(['_items', '_graphic', '_feedback', '_buttons']);
  const hasBlockedUnderscoreBranch = steps.some(
    (step) => step.startsWith('_') && !allowedUnderscoreBranches.has(step),
  );

  if (hasBlockedUnderscoreBranch) {
    return false;
  }

  return true;
}

function getHtmlElementFromUnknown(value: unknown): HTMLElement | null {
  if (!value) {
    return null;
  }

  const candidate = value as { nodeType?: number };
  if (candidate.nodeType === Node.ELEMENT_NODE) {
    return value as HTMLElement;
  }

  return null;
}

function findPreviewRecordRoot(doc: Document, recordId: string): HTMLElement | null {
  const exact = doc.querySelector(`[data-adapt-id="${recordId}"]`);
  const exactElement = getHtmlElementFromUnknown(exact);
  if (exactElement) {
    return exactElement;
  }

  const prefixed = doc.querySelector(`[data-adapt-id^="${recordId}_"]`);
  const prefixedElement = getHtmlElementFromUnknown(prefixed);
  if (prefixedElement) {
    return prefixedElement;
  }

  const byClass = doc.getElementsByClassName(recordId)[0];
  const byClassElement = getHtmlElementFromUnknown(byClass);
  if (byClassElement) {
    return byClassElement;
  }

  return null;
}

function applyPreviewFieldUpdate(targetRoot: HTMLElement, fieldPath: string, newValue: string): boolean {
  const key = getLastPathKey(fieldPath);
  const bodySelectors = '.component__body, .block__body, .article__body, .page__body, [class*="__body"]';
  const titleSelectors = '.component__title, .block__title, .article__title, .page__title, h1, h2, h3, h4';
  const instructionSelectors = '.component__instruction, [class*="instruction"]';

  if (key === 'src') {
    const media = targetRoot.querySelector('img, source, video, audio');
    if (media) {
      media.setAttribute('src', newValue);
      return true;
    }
  }

  if (key === 'alt') {
    const image = targetRoot.querySelector('img');
    if (image) {
      image.setAttribute('alt', stripHtml(newValue));
      return true;
    }
  }

  const selectors =
    /title|displaytitle|label|caption/.test(key)
      ? titleSelectors
      : /instruction/.test(key)
      ? instructionSelectors
      : /body|text|question|feedback/.test(key)
      ? bodySelectors
      : '';

  if (!selectors) {
    return false;
  }

  const target = getHtmlElementFromUnknown(targetRoot.querySelector(selectors));
  if (!target) {
    return false;
  }

  target.innerHTML = newValue;
  return true;
}

function pickPreferredFieldFromTarget(fieldPaths: string[], target: HTMLElement): string {
  if (fieldPaths.length === 0) {
    return '';
  }

  const classHint = typeof target.className === 'string' ? target.className.toLowerCase() : '';
  const tagHint = target.tagName.toLowerCase();

  const isTitle = /^h[1-6]$/.test(tagHint) || classHint.includes('title') || classHint.includes('heading');
  const isInstruction = classHint.includes('instruction');
  const isQuestion = classHint.includes('question');
  const isFeedback = classHint.includes('feedback');
  const isBodyLike =
    classHint.includes('body') || ['p', 'li', 'span', 'div'].includes(tagHint);

  const findBy = (matcher: RegExp): string | undefined =>
    fieldPaths.find((path) => matcher.test(path.toLowerCase()));

  if (isTitle) {
    return findBy(/displaytitle|title/) ?? fieldPaths[0];
  }

  if (isInstruction) {
    return findBy(/instruction/) ?? fieldPaths[0];
  }

  if (isQuestion) {
    return findBy(/question/) ?? fieldPaths[0];
  }

  if (isFeedback) {
    return findBy(/feedback/) ?? fieldPaths[0];
  }

  if (isBodyLike) {
    return findBy(/body|text|src|alt/) ?? fieldPaths[0];
  }

  return fieldPaths[0];
}

function normalizeForMatch(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLowerCase();
}

function pickFieldByTargetText(
  record: JsonObject,
  fieldPaths: string[],
  target: HTMLElement,
): string | null {
  const targetText = normalizeForMatch(target.textContent ?? '');
  if (targetText.length < 3) {
    return null;
  }

  let bestMatch: { path: string; score: number } | null = null;

  fieldPaths.forEach((path) => {
    const fieldText = normalizeForMatch(stripHtml(getHtmlText(getPathValue(record, path))));
    if (!fieldText) {
      return;
    }

    let score = 0;
    if (fieldText === targetText) {
      score = 4;
    } else if (fieldText.includes(targetText)) {
      score = 3;
    } else if (targetText.includes(fieldText)) {
      score = 2;
    }

    if (score > 0) {
      score += Math.min(fieldText.length, targetText.length) / 1000;
      if (!bestMatch || score > bestMatch.score) {
        bestMatch = { path, score };
      }
    }
  });

  return bestMatch?.path ?? null;
}

function inferCollectionFromTarget(target: HTMLElement): AdaptCollectionKey | null {
  if (target.closest('.component')) {
    return 'components';
  }

  if (target.closest('.block')) {
    return 'blocks';
  }

  if (target.closest('.article')) {
    return 'articles';
  }

  if (target.closest('.page, .contentobject')) {
    return 'contentObjects';
  }

  if (target.closest('.course')) {
    return 'course';
  }

  return null;
}

function resolveKnownRecordId(rawId: string, knownRecordIds: Set<string>): string | null {
  if (!rawId) {
    return null;
  }

  if (knownRecordIds.has(rawId)) {
    return rawId;
  }

  const normalizedIds = [rawId.replace(/_c\d+$/i, ''), rawId.replace(/_[a-z]\d+$/i, '')];
  for (const normalizedId of normalizedIds) {
    if (normalizedId && knownRecordIds.has(normalizedId)) {
      return normalizedId;
    }
  }

  for (const knownId of knownRecordIds) {
    if (rawId.startsWith(`${knownId}_`)) {
      return knownId;
    }
  }

  return null;
}

function getAdaptIdFromElement(start: HTMLElement, knownRecordIds: Set<string>): string | null {
  let firstFoundAdaptId: string | null = null;
  let cursor: HTMLElement | null = start;

  while (cursor) {
    const adaptId = cursor.getAttribute('data-adapt-id');
    if (adaptId) {
      if (!firstFoundAdaptId) {
        firstFoundAdaptId = adaptId;
      }

      const resolvedAdaptId = resolveKnownRecordId(adaptId, knownRecordIds);
      if (resolvedAdaptId) {
        return resolvedAdaptId;
      }
    }

    const htmlId = cursor.id;
    if (htmlId) {
      const resolvedHtmlId = resolveKnownRecordId(htmlId, knownRecordIds);
      if (resolvedHtmlId) {
        return resolvedHtmlId;
      }
    }

    for (const className of Array.from(cursor.classList)) {
      const resolvedClassId = resolveKnownRecordId(className, knownRecordIds);
      if (resolvedClassId) {
        return resolvedClassId;
      }
    }

    cursor = cursor.parentElement;
  }

  return firstFoundAdaptId;
}

function formatSelectionTime(timestamp: number | null): string {
  if (!timestamp) {
    return '-';
  }

  return new Date(timestamp).toLocaleTimeString('nl-NL');
}

function getTriggerLabel(trigger: SelectionTrigger): string {
  if (trigger === 'preview-pointerdown') {
    return 'Pointerdown in preview';
  }

  if (trigger === 'preview-click') {
    return 'Klik in preview';
  }

  if (trigger === 'preview-dblclick') {
    return 'Dubbelklik in preview';
  }

  if (trigger === 'inline-commit') {
    return 'Inline bevestiging';
  }

  return 'Onbekend';
}

function getElementFromEventTarget(target: EventTarget | null): HTMLElement | null {
  if (!target) {
    return null;
  }

  const candidate = target as {
    nodeType?: number;
    parentElement?: Element | null;
    closest?: (selector: string) => Element | null;
  };

  // Avoid instanceof checks because iframe elements come from another realm.
  if (candidate.nodeType === Node.ELEMENT_NODE) {
    return target as unknown as HTMLElement;
  }

  if (candidate.parentElement) {
    return candidate.parentElement as HTMLElement;
  }

  return null;
}

function clampSplitRatio(nextValue: number): number {
  if (!Number.isFinite(nextValue)) {
    return defaultSplitRatio;
  }

  return Math.min(maxSplitRatio, Math.max(minSplitRatio, nextValue));
}

function readWorkspaceModePreference(): WorkspaceMode {
  if (typeof window === 'undefined') {
    return 'split';
  }

  const stored = window.localStorage.getItem(workspaceModeStorageKey);
  return stored === 'inline' ? 'inline' : 'split';
}

function readSplitRatioPreference(): number {
  if (typeof window === 'undefined') {
    return defaultSplitRatio;
  }

  const stored = window.localStorage.getItem(splitRatioStorageKey);
  if (!stored) {
    return defaultSplitRatio;
  }

  return clampSplitRatio(Number.parseFloat(stored));
}

function isJsonObjectLike(value: unknown): value is JsonObject {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isPersistedCollectionShape(value: unknown): value is PersistedCollectionShape {
  if (!isJsonObjectLike(value)) {
    return false;
  }

  const shape = value as { items?: unknown; wasArray?: unknown };
  if (!Array.isArray(shape.items) || typeof shape.wasArray !== 'boolean') {
    return false;
  }

  return shape.items.every((item) => isJsonObjectLike(item));
}

function normalizePersistedDraft(rawValue: unknown): PersistedDraftData | null {
  if (!isJsonObjectLike(rawValue)) {
    return null;
  }

  const rawDraft = rawValue as {
    version?: unknown;
    config?: unknown;
    shape?: unknown;
  };

  if (!isJsonObjectLike(rawDraft.config) || !isJsonObjectLike(rawDraft.shape)) {
    return null;
  }

  const rawShape = rawDraft.shape as Record<AdaptCollectionKey, unknown>;

  const courseShape = rawShape.course;
  const contentObjectsShape = rawShape.contentObjects;
  const articlesShape = rawShape.articles;
  const blocksShape = rawShape.blocks;
  const componentsShape = rawShape.components;

  if (
    !isPersistedCollectionShape(courseShape)
    || !isPersistedCollectionShape(contentObjectsShape)
    || !isPersistedCollectionShape(articlesShape)
    || !isPersistedCollectionShape(blocksShape)
    || !isPersistedCollectionShape(componentsShape)
  ) {
    return null;
  }

  return {
    version: typeof rawDraft.version === 'number' ? rawDraft.version : 1,
    config: structuredClone(rawDraft.config),
    shape: {
      course: {
        items: structuredClone(courseShape.items),
        wasArray: courseShape.wasArray,
      },
      contentObjects: {
        items: structuredClone(contentObjectsShape.items),
        wasArray: contentObjectsShape.wasArray,
      },
      articles: {
        items: structuredClone(articlesShape.items),
        wasArray: articlesShape.wasArray,
      },
      blocks: {
        items: structuredClone(blocksShape.items),
        wasArray: blocksShape.wasArray,
      },
      components: {
        items: structuredClone(componentsShape.items),
        wasArray: componentsShape.wasArray,
      },
    },
  };
}

function buildPersistedDraft(pkg: AdaptPackageData): PersistedDraftData {
  return {
    version: 1,
    config: structuredClone(pkg.config),
    shape: {
      course: {
        items: structuredClone(pkg.shape.course.items),
        wasArray: pkg.shape.course.wasArray,
      },
      contentObjects: {
        items: structuredClone(pkg.shape.contentObjects.items),
        wasArray: pkg.shape.contentObjects.wasArray,
      },
      articles: {
        items: structuredClone(pkg.shape.articles.items),
        wasArray: pkg.shape.articles.wasArray,
      },
      blocks: {
        items: structuredClone(pkg.shape.blocks.items),
        wasArray: pkg.shape.blocks.wasArray,
      },
      components: {
        items: structuredClone(pkg.shape.components.items),
        wasArray: pkg.shape.components.wasArray,
      },
    },
  };
}

function applyPersistedDraft(basePkg: AdaptPackageData, draft: PersistedDraftData): AdaptPackageData {
  return {
    ...basePkg,
    config: structuredClone(draft.config),
    shape: {
      ...basePkg.shape,
      course: {
        ...basePkg.shape.course,
        items: structuredClone(draft.shape.course.items),
        wasArray: draft.shape.course.wasArray,
      },
      contentObjects: {
        ...basePkg.shape.contentObjects,
        items: structuredClone(draft.shape.contentObjects.items),
        wasArray: draft.shape.contentObjects.wasArray,
      },
      articles: {
        ...basePkg.shape.articles,
        items: structuredClone(draft.shape.articles.items),
        wasArray: draft.shape.articles.wasArray,
      },
      blocks: {
        ...basePkg.shape.blocks,
        items: structuredClone(draft.shape.blocks.items),
        wasArray: draft.shape.blocks.wasArray,
      },
      components: {
        ...basePkg.shape.components,
        items: structuredClone(draft.shape.components.items),
        wasArray: draft.shape.components.wasArray,
      },
    },
  };
}

function buildDraftStorageKey(packageName: string): string {
  return `${draftStoragePrefix}:${packageName}`;
}

function readDraftFromStorage(packageName: string): PersistedDraftData | null {
  if (typeof window === 'undefined') {
    return null;
  }

  const rawDraft = window.localStorage.getItem(buildDraftStorageKey(packageName));
  if (!rawDraft) {
    return null;
  }

  try {
    const parsedDraft = JSON.parse(rawDraft) as unknown;
    const normalizedDraft = normalizePersistedDraft(parsedDraft);
    if (!normalizedDraft) {
      window.localStorage.removeItem(buildDraftStorageKey(packageName));
      return null;
    }

    return normalizedDraft;
  } catch {
    return null;
  }
}

function writeDraftToStorage(packageName: string, draft: AdaptPackageData): void {
  if (typeof window === 'undefined') {
    return;
  }

  try {
    window.localStorage.setItem(
      buildDraftStorageKey(packageName),
      JSON.stringify(buildPersistedDraft(draft)),
    );
  } catch {
    // Ignore quota/storage errors so editing never blocks.
  }
}

function focusEditableElement(element: HTMLElement): void {
  element.focus();
  const selection = window.getSelection();
  if (!selection) {
    return;
  }

  const range = document.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  selection.removeAllRanges();
  selection.addRange(range);
}

function triggerDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function EditorMode({ selectedPackage, sessionToken, onBackToViewer }: EditorModeProps) {
  const previewFrameRef = useRef<HTMLIFrameElement | null>(null);
  const previewCleanupRef = useRef<(() => void) | null>(null);
  const boundPreviewDocRef = useRef<Document | null>(null);
  const workspaceRef = useRef<HTMLElement | null>(null);
  const pkgRef = useRef<AdaptPackageData | null>(null);
  const packageNameRef = useRef<string | null>(null);
  const draftDirtyRef = useRef<boolean>(false);

  const [pkg, setPkg] = useState<AdaptPackageData | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [selectedFieldPath, setSelectedFieldPath] = useState<string>('');
  const [tinyValue, setTinyValue] = useState<string>('');
  const [exportName, setExportName] = useState<string>('officiele-export.zip');
  const [statusMessage, setStatusMessage] = useState<string>(
    'Kies in de viewer een e-learning en start daarna bewerken.',
  );
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [officialExportReady, setOfficialExportReady] = useState<boolean>(false);
  const [livePreviewToken, setLivePreviewToken] = useState<number>(Date.now());
  const [previewSelectEnabled, setPreviewSelectEnabled] = useState<boolean>(true);
  const [workspaceMode, setWorkspaceMode] = useState<WorkspaceMode>(() => readWorkspaceModePreference());
  const [splitRatio, setSplitRatio] = useState<number>(() => readSplitRatioPreference());
  const [activePageId, setActivePageId] = useState<string>('');
  const [treeFilterInput, setTreeFilterInput] = useState<string>('');
  const [expandedArticleIds, setExpandedArticleIds] = useState<Record<string, boolean>>({});
  const [expandedBlockIds, setExpandedBlockIds] = useState<Record<string, boolean>>({});
  const [showDebugOverlay, setShowDebugOverlay] = useState<boolean>(false);
  const [isPreviewNavigating, setIsPreviewNavigating] = useState<boolean>(false);
  const [hasPendingPersist, setHasPendingPersist] = useState<boolean>(false);
  const [lastSelectionAdaptId, setLastSelectionAdaptId] = useState<string>('-');
  const [lastSelectionCollection, setLastSelectionCollection] =
    useState<AdaptCollectionKey | null>(null);
  const [lastSelectionNodeLabel, setLastSelectionNodeLabel] = useState<string>('-');
  const [lastSelectionFieldPath, setLastSelectionFieldPath] = useState<string>('-');
  const [lastSelectionTrigger, setLastSelectionTrigger] = useState<SelectionTrigger>('unknown');
  const [lastSelectionAt, setLastSelectionAt] = useState<number | null>(null);
  const [previewBridgeActive, setPreviewBridgeActive] = useState<boolean>(false);
  const [lastPreviewEventTag, setLastPreviewEventTag] = useState<string>('-');

  const nodes = useMemo(() => buildNodes(pkg), [pkg]);

  const selectedNode = useMemo(
    () => nodes.find((node) => node.id === selectedNodeId) ?? nodes[0] ?? null,
    [nodes, selectedNodeId],
  );

  const pageNodes = useMemo(
    () => nodes.filter((node) => node.collection === 'contentObjects' && Boolean(node.recordId)),
    [nodes],
  );

  const articleNodes = useMemo(
    () => nodes.filter((node) => node.collection === 'articles' && Boolean(node.recordId)),
    [nodes],
  );

  const blockNodes = useMemo(
    () => nodes.filter((node) => node.collection === 'blocks' && Boolean(node.recordId)),
    [nodes],
  );

  const componentNodes = useMemo(
    () => nodes.filter((node) => node.collection === 'components' && Boolean(node.recordId)),
    [nodes],
  );

  const articleByRecordId = useMemo(() => {
    const map = new Map<string, EditorNode>();
    articleNodes.forEach((node) => {
      if (node.recordId) {
        map.set(node.recordId, node);
      }
    });
    return map;
  }, [articleNodes]);

  const blockByRecordId = useMemo(() => {
    const map = new Map<string, EditorNode>();
    blockNodes.forEach((node) => {
      if (node.recordId) {
        map.set(node.recordId, node);
      }
    });
    return map;
  }, [blockNodes]);

  const articlesByPageId = useMemo(() => {
    const map = new Map<string, EditorNode[]>();
    articleNodes.forEach((node) => {
      const pageId = node.parentId;
      if (!pageId) {
        return;
      }

      const current = map.get(pageId) ?? [];
      current.push(node);
      map.set(pageId, current);
    });
    return map;
  }, [articleNodes]);

  const blocksByArticleId = useMemo(() => {
    const map = new Map<string, EditorNode[]>();
    blockNodes.forEach((node) => {
      const articleId = node.parentId;
      if (!articleId) {
        return;
      }

      const current = map.get(articleId) ?? [];
      current.push(node);
      map.set(articleId, current);
    });
    return map;
  }, [blockNodes]);

  const componentsByBlockId = useMemo(() => {
    const map = new Map<string, EditorNode[]>();
    componentNodes.forEach((node) => {
      const blockId = node.parentId;
      if (!blockId) {
        return;
      }

      const current = map.get(blockId) ?? [];
      current.push(node);
      map.set(blockId, current);
    });
    return map;
  }, [componentNodes]);

  const activePageNode = useMemo(
    () => pageNodes.find((node) => node.recordId === activePageId) ?? null,
    [activePageId, pageNodes],
  );

  const activePageArticles = useMemo(
    () => (activePageId ? articlesByPageId.get(activePageId) ?? [] : []),
    [activePageId, articlesByPageId],
  );

  const treeFilterQuery = useMemo(() => normalizeForMatch(treeFilterInput), [treeFilterInput]);

  const filteredArticleBranches = useMemo<FilteredArticleBranch[]>(() => {
    if (!activePageId) {
      return [];
    }

    const branches: FilteredArticleBranch[] = [];

    activePageArticles.forEach((articleNode) => {
      const articleId = articleNode.recordId;
      if (!articleId) {
        return;
      }

      const rawBlocks = blocksByArticleId.get(articleId) ?? [];
      const blockBranches: FilteredBlockBranch[] = rawBlocks.map((blockNode) => ({
        blockNode,
        components: blockNode.recordId ? componentsByBlockId.get(blockNode.recordId) ?? [] : [],
      }));

      if (!treeFilterQuery) {
        branches.push({ articleNode, blocks: blockBranches });
        return;
      }

      const filteredBlocks = blockBranches
        .map((branch) => {
          const blockMatch = matchesNodeFilter(branch.blockNode, treeFilterQuery);
          const matchingComponents = branch.components.filter((componentNode) =>
            matchesNodeFilter(componentNode, treeFilterQuery),
          );

          if (blockMatch) {
            return branch;
          }

          if (matchingComponents.length > 0) {
            return {
              blockNode: branch.blockNode,
              components: matchingComponents,
            };
          }

          return null;
        })
        .filter((branch): branch is FilteredBlockBranch => Boolean(branch));

      const articleMatch = matchesNodeFilter(articleNode, treeFilterQuery);
      if (articleMatch || filteredBlocks.length > 0) {
        branches.push({
          articleNode,
          blocks: articleMatch ? blockBranches : filteredBlocks,
        });
      }
    });

    return branches;
  }, [activePageArticles, activePageId, blocksByArticleId, componentsByBlockId, treeFilterQuery]);

  const nodeByRecordId = useMemo(() => {
    const map = new Map<string, EditorNode[]>();
    nodes.forEach((node) => {
      if (node.recordId) {
        const current = map.get(node.recordId) ?? [];
        current.push(node);
        map.set(node.recordId, current);
      }
    });
    return map;
  }, [nodes]);

  const knownRecordIds = useMemo(() => new Set(Array.from(nodeByRecordId.keys())), [nodeByRecordId]);

  const selectedPageId = useMemo(() => {
    if (!selectedNode) {
      return null;
    }

    if (selectedNode.collection === 'contentObjects') {
      return selectedNode.recordId;
    }

    if (selectedNode.collection === 'articles') {
      return selectedNode.parentId;
    }

    if (selectedNode.collection === 'blocks') {
      const parentArticle = selectedNode.parentId ? articleByRecordId.get(selectedNode.parentId) : null;
      return parentArticle?.parentId ?? null;
    }

    if (selectedNode.collection === 'components') {
      const parentBlock = selectedNode.parentId ? blockByRecordId.get(selectedNode.parentId) : null;
      const parentArticle = parentBlock?.parentId ? articleByRecordId.get(parentBlock.parentId) : null;
      return parentArticle?.parentId ?? null;
    }

    return null;
  }, [articleByRecordId, blockByRecordId, selectedNode]);

  const selectedRecord = useMemo(() => {
    if (!pkg || !selectedNode) {
      return null;
    }

    return getCollectionItems(pkg, selectedNode.collection)[selectedNode.index] ?? null;
  }, [pkg, selectedNode]);

  const editableFields = useMemo(
    () => (selectedRecord ? collectEditableStringFields(selectedRecord) : []),
    [selectedRecord],
  );

  const livePreviewSrc = useMemo(() => {
    if (!selectedPackage?.indexPath) {
      return '';
    }

    const separator = selectedPackage.indexPath.includes('?') ? '&' : '?';
    return `${selectedPackage.indexPath}${separator}t=${livePreviewToken}`;
  }, [livePreviewToken, selectedPackage?.indexPath]);

  const splitLayoutStyle = useMemo<CSSProperties | undefined>(() => {
    if (workspaceMode !== 'split') {
      return undefined;
    }

    const previewRatio = clampSplitRatio(splitRatio);
    const dockRatio = 100 - previewRatio;

    return {
      '--preview-col': `${previewRatio}fr`,
      '--dock-col': `${dockRatio}fr`,
    } as CSSProperties;
  }, [splitRatio, workspaceMode]);

  useEffect(() => {
    window.localStorage.setItem(workspaceModeStorageKey, workspaceMode);
  }, [workspaceMode]);

  useEffect(() => {
    window.localStorage.setItem(splitRatioStorageKey, String(clampSplitRatio(splitRatio)));
  }, [splitRatio]);

  useEffect(() => {
    pkgRef.current = pkg;
  }, [pkg]);

  function flushDraftToStorage(): void {
    const packageName = packageNameRef.current;
    const currentPkg = pkgRef.current;
    if (!packageName || !currentPkg || !draftDirtyRef.current) {
      return;
    }

    writeDraftToStorage(packageName, currentPkg);
    draftDirtyRef.current = false;
    setHasPendingPersist(false);
  }

  useEffect(() => {
    const beforeUnloadHandler = (): void => {
      flushDraftToStorage();
    };

    window.addEventListener('beforeunload', beforeUnloadHandler);
    return () => {
      window.removeEventListener('beforeunload', beforeUnloadHandler);
      flushDraftToStorage();
    };
  }, []);

  useEffect(() => {
    if (!selectedNode && nodes.length > 0) {
      setSelectedNodeId(nodes[0].id);
    }
  }, [nodes, selectedNode]);

  useEffect(() => {
    if (pageNodes.length === 0) {
      if (activePageId) {
        setActivePageId('');
      }
      return;
    }

    const activeExists = pageNodes.some((node) => node.recordId === activePageId);
    if (!activePageId || !activeExists) {
      const firstPage = pageNodes[0]?.recordId ?? '';
      setActivePageId(firstPage);
    }
  }, [activePageId, pageNodes]);

  useEffect(() => {
    if (selectedPageId && selectedPageId !== activePageId) {
      setActivePageId(selectedPageId);
    }
  }, [activePageId, selectedPageId]);

  useEffect(() => {
    if (!activePageArticles.length) {
      return;
    }

    setExpandedArticleIds((current) => {
      const next = { ...current };
      activePageArticles.forEach((articleNode) => {
        const articleId = articleNode.recordId;
        if (articleId && next[articleId] === undefined) {
          next[articleId] = true;
        }
      });
      return next;
    });
  }, [activePageArticles]);

  useEffect(() => {
    if (!selectedNode?.recordId) {
      return;
    }

    if (selectedNode.collection === 'articles') {
      setExpandedArticleIds((current) => ({
        ...current,
        [selectedNode.recordId]: true,
      }));
      return;
    }

    if (selectedNode.collection === 'blocks') {
      if (selectedNode.parentId) {
        setExpandedArticleIds((current) => ({
          ...current,
          [selectedNode.parentId as string]: true,
        }));
      }

      setExpandedBlockIds((current) => ({
        ...current,
        [selectedNode.recordId as string]: true,
      }));
      return;
    }

    if (selectedNode.collection === 'components' && selectedNode.parentId) {
      const blockNode = blockByRecordId.get(selectedNode.parentId);
      if (blockNode?.recordId) {
        setExpandedBlockIds((current) => ({
          ...current,
          [blockNode.recordId as string]: true,
        }));
      }

      if (blockNode?.parentId) {
        setExpandedArticleIds((current) => ({
          ...current,
          [blockNode.parentId as string]: true,
        }));
      }
    }
  }, [blockByRecordId, selectedNode]);

  useEffect(() => {
    if (!selectedRecord) {
      setSelectedFieldPath('');
      setTinyValue('');
      return;
    }

    if (editableFields.length === 0) {
      setSelectedFieldPath('');
      setTinyValue('');
      return;
    }

    if (!editableFields.includes(selectedFieldPath)) {
      const firstField = editableFields[0];
      setSelectedFieldPath(firstField);
      setTinyValue(getHtmlText(getPathValue(selectedRecord, firstField)));
    }
  }, [editableFields, selectedFieldPath, selectedRecord]);

  useEffect(() => {
    if (!selectedRecord || !selectedFieldPath) {
      return;
    }

    setTinyValue(getHtmlText(getPathValue(selectedRecord, selectedFieldPath)));
  }, [selectedFieldPath, selectedRecord]);

  useEffect(() => {
    async function startTempSession(): Promise<void> {
      flushDraftToStorage();

      if (!selectedPackage) {
        setPkg(null);
        packageNameRef.current = null;
        draftDirtyRef.current = false;
        setHasPendingPersist(false);
        setActivePageId('');
        setTreeFilterInput('');
        setExpandedArticleIds({});
        setExpandedBlockIds({});
        setStatusMessage('Kies in de viewer een e-learning en start daarna bewerken.');
        return;
      }

      setBusy(true);
      setErrorMessage('');

      try {
        const response = await fetch(`/examples/${encodeURIComponent(selectedPackage.name)}`);
        if (!response.ok) {
          throw new Error('Kon bronpakket niet ophalen uit examples.');
        }

        const blob = await response.blob();
        const sourceFile = new File([blob], selectedPackage.name, { type: 'application/zip' });
        const parsed = await parseAdaptPackage(sourceFile);
        const draft = readDraftFromStorage(selectedPackage.name);
        const initialPackage = draft ? applyPersistedDraft(parsed, draft) : parsed;

        setPkg(initialPackage);
        packageNameRef.current = selectedPackage.name;
        draftDirtyRef.current = false;
        setHasPendingPersist(false);
        setSelectedNodeId('');
        setActivePageId('');
        setTreeFilterInput('');
        setExpandedArticleIds({});
        setExpandedBlockIds({});
        setExportName(buildCloneName(selectedPackage.name));
        setOfficialExportReady(false);
        setLivePreviewToken(Date.now());
        setLastSelectionAdaptId('-');
        setLastSelectionCollection(null);
        setLastSelectionNodeLabel('-');
        setLastSelectionFieldPath('-');
        setLastSelectionTrigger('unknown');
        setLastSelectionAt(null);
        setPreviewBridgeActive(false);
        setLastPreviewEventTag('-');
        if (draft) {
          setStatusMessage(
            `Tijdelijke clone-sessie hersteld voor ${selectedPackage.name}. Eerdere wijzigingen zijn geladen en worden live bijgewerkt.`,
          );
        } else {
          setStatusMessage(
            `Tijdelijke clone-sessie gestart voor ${selectedPackage.name}. Pas na "Klaar met bewerken" kun je officieel exporteren.`,
          );
        }
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : 'Clone-sessie starten mislukt');
        setStatusMessage('Clone-sessie starten mislukt.');
      } finally {
        setBusy(false);
      }
    }

    void startTempSession();
  }, [selectedPackage, sessionToken]);

  function syncLivePreview(
    oldValue: string,
    newValue: string,
    fieldPath: string,
    recordId: string | null,
  ): void {
    const frame = previewFrameRef.current;
    const doc = frame?.contentDocument;

    if (!doc || !doc.body) {
      return;
    }

    if (recordId) {
      const recordRoot = findPreviewRecordRoot(doc, recordId);
      if (recordRoot && applyPreviewFieldUpdate(recordRoot, fieldPath, newValue)) {
        return;
      }
    }

    const oldHtml = oldValue.trim();
    if (oldHtml && doc.body.innerHTML.includes(oldHtml)) {
      doc.body.innerHTML = doc.body.innerHTML.split(oldHtml).join(newValue);
      return;
    }

    const oldText = stripHtml(oldValue).trim();
    const newText = stripHtml(newValue);

    if (!oldText) {
      return;
    }

    replaceTextNodes(doc.body, oldText, newText);
  }

  function updateRecordByNode(node: EditorNode, updater: (record: JsonObject) => void): void {
    if (!pkg) {
      return;
    }

    const currentRecord = getCollectionItems(pkg, node.collection)[node.index];
    if (!currentRecord) {
      return;
    }

    const nextRecord = structuredClone(currentRecord) as JsonObject;
    updater(nextRecord);

    setPkg(updateCollectionItem(pkg, node.collection, node.index, nextRecord));
    setOfficialExportReady(false);
    draftDirtyRef.current = true;
    setHasPendingPersist(true);
  }

  function updateSelectedRecord(updater: (record: JsonObject) => void): void {
    if (!selectedNode) {
      return;
    }

    updateRecordByNode(selectedNode, updater);
  }

  function handleFieldChange(path: string, value: string): void {
    if (!selectedRecord) {
      return;
    }

    const oldValue = getHtmlText(getPathValue(selectedRecord, path));

    updateSelectedRecord((record) => {
      setPathValue(record, path, value);
    });

    if (livePreviewSrc) {
      syncLivePreview(oldValue, value, path, selectedNode?.recordId ?? null);
    }
  }

  function handleTinyEditorChange(nextValue: string): void {
    setTinyValue(nextValue);

    if (!selectedFieldPath || busy || !pkg) {
      return;
    }

    handleFieldChange(selectedFieldPath, nextValue);
  }

  function resolveNodeForAdaptId(adaptId: string, target: HTMLElement): EditorNode | null {
    const candidates = nodeByRecordId.get(adaptId) ?? [];
    if (candidates.length === 0) {
      return null;
    }

    const collectionHint = inferCollectionFromTarget(target);
    if (collectionHint) {
      const byHint = candidates.find((candidate) => candidate.collection === collectionHint);
      if (byHint) {
        return byHint;
      }
    }

    if (selectedNode) {
      const selectedCandidate = candidates.find((candidate) => candidate.id === selectedNode.id);
      if (selectedCandidate) {
        return selectedCandidate;
      }
    }

    return candidates[0];
  }

  function handlePreviewSelection(
    adaptId: string,
    target: HTMLElement,
    trigger: SelectionTrigger,
  ): void {
    if (!pkg) {
      return;
    }

    const node = resolveNodeForAdaptId(adaptId, target);
    if (!node) {
      setStatusMessage('Klikte element kon niet worden gekoppeld aan een bewerkbaar onderdeel.');
      setLastSelectionAdaptId(adaptId);
      setLastSelectionCollection(null);
      setLastSelectionNodeLabel('-');
      setLastSelectionFieldPath('-');
      setLastSelectionTrigger(trigger);
      setLastSelectionAt(Date.now());
      return;
    }

    const record = getCollectionItems(pkg, node.collection)[node.index];
    if (!record) {
      return;
    }

    const fields = collectEditableStringFields(record);
    setSelectedNodeId(node.id);

    if (fields.length > 0) {
      const preferredField =
        pickFieldByTargetText(record, fields, target) ?? pickPreferredFieldFromTarget(fields, target);
      setSelectedFieldPath(preferredField);
      setTinyValue(getHtmlText(getPathValue(record, preferredField)));
      const fieldLabel = preferredField.split('.').join(' > ');
      setStatusMessage(
        `Geselecteerd: ${collectionLabels[node.collection]} -> ${node.label} (veld: ${fieldLabel})`,
      );
      setLastSelectionAdaptId(adaptId);
      setLastSelectionCollection(node.collection);
      setLastSelectionNodeLabel(node.label);
      setLastSelectionFieldPath(preferredField);
      setLastSelectionTrigger(trigger);
      setLastSelectionAt(Date.now());
      return;
    }

    setStatusMessage(`${collectionLabels[node.collection]} -> ${node.label} heeft geen bewerkbare tekstvelden.`);
    setLastSelectionAdaptId(adaptId);
    setLastSelectionCollection(node.collection);
    setLastSelectionNodeLabel(node.label);
    setLastSelectionFieldPath('-');
    setLastSelectionTrigger(trigger);
    setLastSelectionAt(Date.now());
  }

  function handlePreviewInlineCommit(adaptId: string, target: HTMLElement, nextValue: string): void {
    if (!pkg) {
      return;
    }

    const node = resolveNodeForAdaptId(adaptId, target);
    if (!node) {
      return;
    }

    const record = getCollectionItems(pkg, node.collection)[node.index];
    if (!record) {
      return;
    }

    const fields = collectEditableStringFields(record);
    if (fields.length === 0) {
      return;
    }

    const preferredField =
      pickFieldByTargetText(record, fields, target) ?? pickPreferredFieldFromTarget(fields, target);
    const oldValue = getHtmlText(getPathValue(record, preferredField));
    if (oldValue === nextValue) {
      return;
    }

    updateRecordByNode(node, (nextRecord) => {
      setPathValue(nextRecord, preferredField, nextValue);
    });

    syncLivePreview(oldValue, nextValue, preferredField, node.recordId);

    setSelectedNodeId(node.id);
    setSelectedFieldPath(preferredField);
    setTinyValue(nextValue);
    const fieldLabel = preferredField.split('.').join(' > ');
    setStatusMessage(
      `Direct aangepast: ${collectionLabels[node.collection]} -> ${node.label} (veld: ${fieldLabel})`,
    );
    setLastSelectionAdaptId(adaptId);
    setLastSelectionCollection(node.collection);
    setLastSelectionNodeLabel(node.label);
    setLastSelectionFieldPath(preferredField);
    setLastSelectionTrigger('inline-commit');
    setLastSelectionAt(Date.now());
  }

  function handleMarkReadyForOfficialExport(): void {
    if (!pkg) {
      return;
    }

    setOfficialExportReady(true);
    setStatusMessage('Sessie gemarkeerd als klaar. Je kunt nu officieel exporteren.');
  }

  function handleRefreshLivePreview(): void {
    if (!livePreviewSrc) {
      return;
    }

    setIsPreviewNavigating(true);
    setLivePreviewToken(Date.now());
    setStatusMessage('Live preview opnieuw geladen.');
  }

  function applyDraftValuesToPreview(doc: Document): void {
    if (!pkg) {
      return;
    }

    // Do not re-apply draft values while inline contenteditable is active.
    if (doc.querySelector('.editor-inline-editing')) {
      return;
    }

    nodes.forEach((node) => {
      if (!node.recordId) {
        return;
      }

      const record = getCollectionItems(pkg, node.collection)[node.index];
      if (!record) {
        return;
      }

      const recordRoot = findPreviewRecordRoot(doc, node.recordId);
      if (!recordRoot) {
        return;
      }

      const editablePaths = collectEditableStringFields(record);
      editablePaths.forEach((path) => {
        const value = getHtmlText(getPathValue(record, path));
        if (!shouldApplyDraftFieldToPreview(path, value)) {
          return;
        }

        applyPreviewFieldUpdate(recordRoot, path, value);
      });
    });
  }

  function getPageIdForNode(node: EditorNode): string | null {
    if (node.collection === 'contentObjects') {
      return node.recordId;
    }

    if (node.collection === 'articles') {
      return node.parentId;
    }

    if (node.collection === 'blocks') {
      const parentArticle = node.parentId ? articleByRecordId.get(node.parentId) : null;
      return parentArticle?.parentId ?? null;
    }

    if (node.collection === 'components') {
      const parentBlock = node.parentId ? blockByRecordId.get(node.parentId) : null;
      const parentArticle = parentBlock?.parentId ? articleByRecordId.get(parentBlock.parentId) : null;
      return parentArticle?.parentId ?? null;
    }

    return null;
  }

  function navigatePreviewToPage(pageId: string): boolean {
    const frameWindow = previewFrameRef.current?.contentWindow;
    if (!frameWindow) {
      return false;
    }

    const nextHash = `#/id/${pageId}`;
    if (frameWindow.location.hash === nextHash) {
      return false;
    }

    setIsPreviewNavigating(true);
    frameWindow.location.hash = nextHash;
    return true;
  }

  function scrollPreviewToRecordId(recordId: string, attempt = 0): void {
    const frame = previewFrameRef.current;
    const doc = frame?.contentDocument;

    if (!doc) {
      if (attempt < 20) {
        window.setTimeout(() => {
          scrollPreviewToRecordId(recordId, attempt + 1);
        }, 120);
      }
      return;
    }

    const targetRoot = findPreviewRecordRoot(doc, recordId);
    if (!targetRoot) {
      if (attempt < 20) {
        window.setTimeout(() => {
          scrollPreviewToRecordId(recordId, attempt + 1);
        }, 120);
      } else {
        setIsPreviewNavigating(false);
      }
      return;
    }

    try {
      targetRoot.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    } catch {
      targetRoot.scrollIntoView();
    }

    targetRoot.classList.add('editor-scroll-focus');
    window.setTimeout(() => {
      targetRoot.classList.remove('editor-scroll-focus');
    }, 900);
    setIsPreviewNavigating(false);
  }

  function handleTreeNodeSelect(node: EditorNode): void {
    setSelectedNodeId(node.id);

    const targetPageId = getPageIdForNode(node);
    const didNavigate = targetPageId ? navigatePreviewToPage(targetPageId) : false;
    if (targetPageId) {
      setActivePageId(targetPageId);
    }

    if (node.recordId) {
      const delay = didNavigate ? 260 : 0;
      window.setTimeout(() => {
        scrollPreviewToRecordId(node.recordId as string);
      }, delay);
    }
  }

  function updateSplitRatio(nextValue: number): void {
    setSplitRatio(clampSplitRatio(nextValue));
  }

  function handleSplitterPointerDown(event: ReactPointerEvent<HTMLDivElement>): void {
    if (workspaceMode !== 'split') {
      return;
    }

    const root = workspaceRef.current;
    if (!root) {
      return;
    }

    const computeRatio = (clientX: number): number => {
      const bounds = root.getBoundingClientRect();
      if (bounds.width <= 0) {
        return splitRatio;
      }

      const relativeX = clientX - bounds.left;
      return clampSplitRatio((relativeX / bounds.width) * 100);
    };

    event.preventDefault();
    updateSplitRatio(computeRatio(event.clientX));

    const pointerMoveHandler = (moveEvent: PointerEvent): void => {
      updateSplitRatio(computeRatio(moveEvent.clientX));
    };

    const pointerEndHandler = (): void => {
      window.removeEventListener('pointermove', pointerMoveHandler);
      window.removeEventListener('pointerup', pointerEndHandler);
      window.removeEventListener('pointercancel', pointerEndHandler);
    };

    window.addEventListener('pointermove', pointerMoveHandler);
    window.addEventListener('pointerup', pointerEndHandler);
    window.addEventListener('pointercancel', pointerEndHandler);
  }

  function handleSplitterKeyDown(event: ReactKeyboardEvent<HTMLDivElement>): void {
    if (workspaceMode !== 'split') {
      return;
    }

    if (event.key === 'ArrowLeft') {
      event.preventDefault();
      updateSplitRatio(splitRatio - 2);
      return;
    }

    if (event.key === 'ArrowRight') {
      event.preventDefault();
      updateSplitRatio(splitRatio + 2);
      return;
    }

    if (event.key === 'Home') {
      event.preventDefault();
      updateSplitRatio(minSplitRatio);
      return;
    }

    if (event.key === 'End') {
      event.preventDefault();
      updateSplitRatio(maxSplitRatio);
    }
  }

  useEffect(() => {
    const frame = previewFrameRef.current;

    function clearBindings(): void {
      if (previewCleanupRef.current) {
        previewCleanupRef.current();
        previewCleanupRef.current = null;
      }
      boundPreviewDocRef.current = null;
      setPreviewBridgeActive(false);
    }

    function bindPreviewBridge(): void {
      if (!pkg || !frame) {
        clearBindings();
        return;
      }

      const doc = frame.contentDocument;
      if (!doc || !doc.body) {
        return;
      }

      applyDraftValuesToPreview(doc);

      if (!previewSelectEnabled) {
        clearBindings();
        return;
      }

      if (boundPreviewDocRef.current === doc && previewCleanupRef.current) {
        return;
      }

      clearBindings();
      boundPreviewDocRef.current = doc;

      setPreviewBridgeActive(true);

      const styleId = 'editor-preview-bridge-style';
      if (!doc.getElementById(styleId)) {
        const style = doc.createElement('style');
        style.id = styleId;
        style.textContent = `
          [data-adapt-id] { cursor: pointer; }
          [data-adapt-id]:hover { outline: 2px solid rgba(6, 123, 194, 0.35); outline-offset: 2px; }
          .editor-inline-editing { outline: 2px solid rgba(6, 123, 194, 0.75) !important; }
          .editor-scroll-focus { outline: 3px solid rgba(6, 123, 194, 0.85) !important; outline-offset: 3px; }
        `;
        doc.head.appendChild(style);
      }

      const handlePreviewPointerSelection = (
        target: HTMLElement,
        trigger: SelectionTrigger,
      ): void => {
        setLastPreviewEventTag(target.tagName.toLowerCase());

        const adaptId = getAdaptIdFromElement(target, knownRecordIds);
        if (!adaptId) {
          setStatusMessage('Klik op een inhoudsblok binnen de e-learning om te bewerken.');
          setLastSelectionAdaptId('-');
          setLastSelectionCollection(null);
          setLastSelectionNodeLabel('-');
          setLastSelectionFieldPath('-');
          setLastSelectionTrigger('unknown');
          setLastSelectionAt(Date.now());
          return;
        }

        handlePreviewSelection(adaptId, target, trigger);
      };

      const pointerDownHandler = (event: PointerEvent): void => {
        const target = getElementFromEventTarget(event.target);
        if (!target) {
          return;
        }

        handlePreviewPointerSelection(target, 'preview-pointerdown');
      };

      const clickHandler = (event: MouseEvent): void => {
        const target = getElementFromEventTarget(event.target);
        if (!target) {
          return;
        }

        handlePreviewPointerSelection(target, 'preview-click');
      };

      const doubleClickHandler = (event: MouseEvent): void => {
        const target = getElementFromEventTarget(event.target);
        if (!target) {
          return;
        }

        setLastPreviewEventTag(target.tagName.toLowerCase());

        const adaptId = getAdaptIdFromElement(target, knownRecordIds);
        if (!adaptId) {
          return;
        }

        const candidate = target.closest('h1, h2, h3, h4, h5, h6, p, li, span, div');
        if (!candidate) {
          return;
        }

        if (candidate.closest('button, a, input, textarea, label')) {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
        handlePreviewSelection(adaptId, candidate as HTMLElement, 'preview-dblclick');

        if ((candidate as HTMLElement).classList.contains('editor-inline-editing')) {
          return;
        }

        const editableCandidate = candidate as HTMLElement;
        const initialValue = editableCandidate.innerHTML;

        const finish = (commit: boolean): void => {
          editableCandidate.removeEventListener('keydown', keydownHandler);
          editableCandidate.removeEventListener('blur', blurHandler);
          editableCandidate.removeAttribute('contenteditable');
          editableCandidate.classList.remove('editor-inline-editing');

          if (!commit) {
            editableCandidate.innerHTML = initialValue;
            return;
          }

          handlePreviewInlineCommit(adaptId, editableCandidate, editableCandidate.innerHTML);
        };

        const keydownHandler = (keydownEvent: KeyboardEvent): void => {
          if (keydownEvent.key === 'Escape') {
            keydownEvent.preventDefault();
            finish(false);
            return;
          }

          if ((keydownEvent.ctrlKey || keydownEvent.metaKey) && keydownEvent.key === 'Enter') {
            keydownEvent.preventDefault();
            finish(true);
            return;
          }
        };

        const blurHandler = (): void => {
          finish(true);
        };

        editableCandidate.setAttribute('contenteditable', 'true');
        editableCandidate.classList.add('editor-inline-editing');
        editableCandidate.addEventListener('keydown', keydownHandler);
        editableCandidate.addEventListener('blur', blurHandler, { once: true });
        focusEditableElement(editableCandidate);
      };

      doc.addEventListener('pointerdown', pointerDownHandler, true);
      doc.addEventListener('click', clickHandler, true);
      doc.addEventListener('dblclick', doubleClickHandler, true);

      previewCleanupRef.current = () => {
        doc.removeEventListener('pointerdown', pointerDownHandler, true);
        doc.removeEventListener('click', clickHandler, true);
        doc.removeEventListener('dblclick', doubleClickHandler, true);
      };
    }

    const loadHandler = (): void => {
      bindPreviewBridge();
      setIsPreviewNavigating(false);
    };

    if (frame) {
      frame.addEventListener('load', loadHandler);
    }

    bindPreviewBridge();

    const rebindInterval = window.setInterval(() => {
      bindPreviewBridge();
    }, 600);

    return () => {
      window.clearInterval(rebindInterval);
      if (frame) {
        frame.removeEventListener('load', loadHandler);
      }
      clearBindings();
    };
  }, [knownRecordIds, livePreviewSrc, nodeByRecordId, pkg, previewSelectEnabled]);

  async function handleOfficialExport(): Promise<void> {
    if (!pkg || !officialExportReady) {
      return;
    }

    setBusy(true);
    setErrorMessage('');

    try {
      flushDraftToStorage();
      const blob = await serializeAdaptPackage(pkg);
      triggerDownload(blob, exportName || buildCloneName(pkg.packageName));
      setStatusMessage(`Officieel exportbestand gemaakt: ${exportName}`);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : 'Officiële export mislukt');
    } finally {
      setBusy(false);
    }
  }

  function handleBackToViewer(): void {
    flushDraftToStorage();
    onBackToViewer();
  }

  return (
    <>
      <header className="panel mode-header">
        <div>
          <p className="eyebrow">Editor</p>
          <h2>Tijdelijke clone-sessie</h2>
        </div>
        <div className="status-stack">
          <p className="status-line">{statusMessage}</p>
          {errorMessage ? <p className="error-line">{errorMessage}</p> : null}
        </div>
      </header>

      <main className="editor-layout">
        <aside className="panel panel-nav editor-sidebar">
          <section className="panel-section">
            <h3>Bron uit viewer</h3>
            <p className="muted">
              {selectedPackage ? selectedPackage.name : 'Nog geen e-learning gekozen in viewer.'}
            </p>
            <p className="muted">Editor gebruikt automatisch een tijdelijke clone in geheugen.</p>
          </section>

          <section className="panel-section">
            <h3>Pagina's</h3>
            <div className="page-switcher">
              {pageNodes.map((pageNode) => (
                <button
                  key={pageNode.id}
                  type="button"
                  className={`node-item ${activePageId === pageNode.recordId ? 'active' : ''}`}
                  onClick={() => {
                    if (pageNode.recordId) {
                      setActivePageId(pageNode.recordId);
                    }
                    handleTreeNodeSelect(pageNode);
                  }}
                >
                  {pageNode.label}
                </button>
              ))}
              {pageNodes.length === 0 ? <p className="muted">Nog geen pagina's gevonden in deze clone.</p> : null}
            </div>
          </section>

          <section className="panel-section">
            <h3>Onderdelen van pagina</h3>
            <p className="muted">
              {activePageNode
                ? `Actieve pagina: ${activePageNode.label}`
                : 'Selecteer eerst een pagina om onderdelen te tonen.'}
            </p>
            <label className="tree-filter-field" htmlFor="treeFilterInput">
              <span className="tree-filter-label">Zoek in deze pagina</span>
              <input
                id="treeFilterInput"
                value={treeFilterInput}
                onChange={(event) => setTreeFilterInput(event.target.value)}
                placeholder="Zoek op titel of id"
                disabled={!activePageNode}
              />
            </label>
            <div className="node-list tree-list">
              {filteredArticleBranches.map((articleBranch) => {
                const articleNode = articleBranch.articleNode;
                const articleId = articleNode.recordId;
                if (!articleId) {
                  return null;
                }

                const articleOpen = treeFilterQuery ? true : (expandedArticleIds[articleId] ?? true);
                const articleBlocks = articleBranch.blocks;

                return (
                  <div key={articleNode.id} className="tree-node">
                    <div className="tree-row">
                      <button
                        type="button"
                        className="tree-toggle"
                        onClick={() =>
                          setExpandedArticleIds((current) => ({
                            ...current,
                            [articleId]: !(current[articleId] ?? true),
                          }))
                        }
                        aria-label={articleOpen ? 'Artikel inklappen' : 'Artikel uitklappen'}
                      >
                        {articleOpen ? '▾' : '▸'}
                      </button>
                      <button
                        type="button"
                        className={`node-item ${selectedNode?.id === articleNode.id ? 'active' : ''}`}
                        onClick={() => handleTreeNodeSelect(articleNode)}
                      >
                        {articleNode.label}
                      </button>
                    </div>

                    {articleOpen ? (
                      <div className="tree-children">
                        {articleBlocks.map((blockBranch) => {
                          const blockNode = blockBranch.blockNode;
                          const blockId = blockNode.recordId;
                          if (!blockId) {
                            return null;
                          }

                          const blockOpen = treeFilterQuery ? true : (expandedBlockIds[blockId] ?? false);
                          const blockComponents = blockBranch.components;

                          return (
                            <div key={blockNode.id} className="tree-node">
                              <div className="tree-row">
                                <button
                                  type="button"
                                  className="tree-toggle"
                                  onClick={() =>
                                    setExpandedBlockIds((current) => ({
                                      ...current,
                                      [blockId]: !(current[blockId] ?? false),
                                    }))
                                  }
                                  aria-label={blockOpen ? 'Block inklappen' : 'Block uitklappen'}
                                >
                                  {blockOpen ? '▾' : '▸'}
                                </button>
                                <button
                                  type="button"
                                  className={`node-item ${selectedNode?.id === blockNode.id ? 'active' : ''}`}
                                  onClick={() => handleTreeNodeSelect(blockNode)}
                                >
                                  {blockNode.label}
                                </button>
                              </div>

                              {blockOpen ? (
                                <div className="tree-children">
                                  {blockComponents.map((componentNode) => (
                                    <div key={componentNode.id} className="tree-row tree-leaf-row">
                                      <span className="tree-spacer" aria-hidden="true" />
                                      <button
                                        type="button"
                                        className={`node-item ${selectedNode?.id === componentNode.id ? 'active' : ''}`}
                                        onClick={() => handleTreeNodeSelect(componentNode)}
                                      >
                                        {componentNode.label}
                                      </button>
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}

                        {articleBlocks.length === 0 ? <p className="muted">Geen blocks in dit artikel.</p> : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}

              {activePageNode && filteredArticleBranches.length === 0 ? (
                <p className="muted">
                  {treeFilterQuery
                    ? 'Geen onderdelen gevonden voor deze zoekterm in de actieve pagina.'
                    : 'Geen artikelen gevonden in deze pagina.'}
                </p>
              ) : null}
            </div>
          </section>

          <section className="panel-section">
            <h3>Sessie-acties</h3>
            <div className="control-row">
              <button type="button" className="ghost-button" onClick={handleBackToViewer}>
                Terug naar viewer
              </button>
              <button
                type="button"
                onClick={handleMarkReadyForOfficialExport}
                disabled={!pkg || busy}
              >
                Klaar met bewerken
              </button>
            </div>
            {hasPendingPersist ? (
              <p className="muted">Conceptwijzigingen worden opgeslagen zodra je de editor verlaat.</p>
            ) : null}
          </section>

          <section className="panel-section">
            <h3>Officiële export</h3>
            <label className="field-label" htmlFor="exportNameInput">
              Bestandsnaam
            </label>
            <input
              id="exportNameInput"
              value={exportName}
              onChange={(event) => setExportName(event.target.value)}
              disabled={!pkg || busy}
            />
            <button
              type="button"
              onClick={() => void handleOfficialExport()}
              disabled={!pkg || busy || !officialExportReady}
            >
              Maak officieel exportbestand
            </button>
          </section>
        </aside>

        <section
          ref={workspaceRef}
          className={`panel player-panel editor-workspace editor-workspace-${workspaceMode}`}
          style={splitLayoutStyle}
        >
          <section className="panel-section editor-preview-shell">
            <h3>Live e-learning preview</h3>
            <div className={`preview-mode-badge ${previewSelectEnabled ? 'active' : 'inactive'}`}>
              <span className="preview-mode-dot" aria-hidden="true" />
              {previewSelectEnabled ? 'Selectiemodus staat aan' : 'Selectiemodus staat uit'}
            </div>
            {isPreviewNavigating ? <p className="preview-loading-chip">Pagina laden...</p> : null}
            <div className="control-row">
              <button
                type="button"
                className={workspaceMode === 'split' ? '' : 'ghost-button'}
                onClick={() => setWorkspaceMode('split')}
                disabled={busy}
              >
                Split-panel
              </button>
              <button
                type="button"
                className={workspaceMode === 'inline' ? '' : 'ghost-button'}
                onClick={() => setWorkspaceMode('inline')}
                disabled={busy}
              >
                Direct in preview
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={handleRefreshLivePreview}
                disabled={!livePreviewSrc || busy}
              >
                Herlaad preview
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setPreviewSelectEnabled((current) => !current)}
                disabled={!livePreviewSrc || busy}
              >
                {previewSelectEnabled ? 'Schakel preview-selectie uit' : 'Schakel preview-selectie in'}
              </button>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setShowDebugOverlay((current) => !current)}
                disabled={!livePreviewSrc}
              >
                {showDebugOverlay ? 'Verberg debug' : 'Toon debug'}
              </button>
            </div>

            {livePreviewSrc ? (
              <div className="preview-frame-wrap">
                <iframe
                  ref={previewFrameRef}
                  key={livePreviewSrc}
                  title="Live editor preview"
                  src={livePreviewSrc}
                  className="editor-live-frame"
                  allow="autoplay; fullscreen"
                  sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
                />

                <button
                  type="button"
                  className="debug-overlay-toggle"
                  onClick={() => setShowDebugOverlay((current) => !current)}
                  aria-label={showDebugOverlay ? 'Verberg debug-overlay' : 'Toon debug-overlay'}
                  title={showDebugOverlay ? 'Verberg debug-overlay' : 'Toon debug-overlay'}
                >
                  {showDebugOverlay ? '×' : 'i'}
                </button>

                {showDebugOverlay ? (
                  <div className="selection-debug-overlay" aria-live="polite">
                    <p className="selection-debug-title">Selectie debug</p>
                    <p className="selection-debug-row">
                      Adapt ID: <strong>{lastSelectionAdaptId}</strong>
                    </p>
                    <p className="selection-debug-row">
                      Collectie:{' '}
                      <strong>
                        {lastSelectionCollection ? collectionLabels[lastSelectionCollection] : '-'}
                      </strong>
                    </p>
                    <p className="selection-debug-row">
                      Onderdeel: <strong>{lastSelectionNodeLabel}</strong>
                    </p>
                    <p className="selection-debug-row">
                      Veld: <strong>{lastSelectionFieldPath}</strong>
                    </p>
                    <p className="selection-debug-row">
                      Trigger: <strong>{getTriggerLabel(lastSelectionTrigger)}</strong>
                    </p>
                    <p className="selection-debug-row">
                      Bridge: <strong>{previewBridgeActive ? 'actief' : 'niet gekoppeld'}</strong>
                    </p>
                    <p className="selection-debug-row">
                      Laatste target tag: <strong>{lastPreviewEventTag}</strong>
                    </p>
                    <p className="selection-debug-row">
                      Tijd: <strong>{formatSelectionTime(lastSelectionAt)}</strong>
                    </p>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="muted">Voor live preview: kies eerst een e-learning in viewer en start bewerken.</p>
            )}
          </section>

          {workspaceMode === 'split' ? (
            <>
              <div
                className="editor-splitter"
                role="separator"
                aria-orientation="vertical"
                aria-label="Verplaats breedte van TinyMCE paneel"
                aria-valuemin={minSplitRatio}
                aria-valuemax={maxSplitRatio}
                aria-valuenow={Math.round(clampSplitRatio(splitRatio))}
                tabIndex={0}
                onPointerDown={handleSplitterPointerDown}
                onKeyDown={handleSplitterKeyDown}
              />

              <section className="panel-section editor-dock">
                <h3>Bewerken met TinyMCE</h3>
                {selectedRecord ? (
                  editableFields.length > 0 ? (
                    <div className="field-grid">
                      <label className="field-block" htmlFor="fieldPathSelect">
                        <span>Te bewerken veld</span>
                        <select
                          id="fieldPathSelect"
                          value={selectedFieldPath}
                          onChange={(event) => setSelectedFieldPath(event.target.value)}
                          disabled={busy || editableFields.length === 0}
                        >
                          {editableFields.map((fieldPath) => (
                            <option key={fieldPath} value={fieldPath}>
                              {fieldPath}
                            </option>
                          ))}
                        </select>
                      </label>

                      <div className="field-block">
                        <span>TinyMCE editor</span>
                        <TinyMceEditor
                          apiKey={tinyMceApiKey}
                          value={tinyValue}
                          onEditorChange={handleTinyEditorChange}
                          tinymceScriptSrc={`https://cdn.tiny.cloud/1/${tinyMceApiKey}/tinymce/7/tinymce.min.js`}
                          disabled={busy || !selectedFieldPath || !pkg}
                          init={{
                            height: 320,
                            menubar: false,
                            plugins: 'lists link table code',
                            toolbar:
                              'undo redo | blocks | bold italic underline | bullist numlist | link | table | removeformat | code',
                            branding: false,
                            statusbar: false,
                          }}
                        />
                      </div>

                      <p className="muted">
                        Wijzigingen gaan naar de tijdelijke clone en worden live geprobeerd te tonen in de echte preview.
                      </p>
                    </div>
                  ) : (
                    <p className="muted">Geen bewerkbare tekstvelden gevonden.</p>
                  )
                ) : (
                  <p className="muted">Selecteer een item om te bewerken.</p>
                )}
              </section>
            </>
          ) : (
            <section className="panel-section editor-inline-note">
              <h3>Inline modus actief</h3>
              <p className="muted">
                Dubbelklik direct in de preview om tekst te bewerken. Deze modus is bedoeld voor snelle
                context-aanpassingen.
              </p>
              <p className="muted">
                Huidig veld: {selectedFieldPath || '-'}
              </p>
              <button
                type="button"
                className="ghost-button"
                onClick={() => setWorkspaceMode('split')}
                disabled={busy}
              >
                Open TinyMCE paneel
              </button>
            </section>
          )}
        </section>
      </main>
    </>
  );
}

export default EditorMode;
