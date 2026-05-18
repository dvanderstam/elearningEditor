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
  collectionOrder,
  getCollectionItems,
  parseAdaptPackage,
  serializeAdaptPackage,
  updateCollectionItem,
  writeFieldAtPath,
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

const collectionChip: Record<AdaptCollectionKey, string> = {
  course: 'C',
  contentObjects: 'P',
  articles: 'A',
  blocks: 'B',
  components: 'C',
};

const collectionChipClass: Record<AdaptCollectionKey, string> = {
  course: 'tree-type-component',
  contentObjects: 'tree-type-page',
  articles: 'tree-type-article',
  blocks: 'tree-type-block',
  components: 'tree-type-component',
};

// ── FieldDef: typed property panel definitions ──────────────────────────────

type FieldKind = 'richtext' | 'text' | 'toggle' | 'number' | 'select' | 'url';

interface SelectOption { value: string; label: string; }

interface FieldDef {
  kind: FieldKind;
  path: string;
  label: string;
  options?: SelectOption[]; // only for 'select'
  min?: number;             // only for 'number'
  placeholder?: string;
}

interface PropTab {
  id: string;
  label: string;
  fields: FieldDef[];
}

function field(kind: FieldKind, path: string, label: string, extra?: Partial<FieldDef>): FieldDef {
  return { kind, path, label, ...extra };
}

const layoutOptions: SelectOption[] = [
  { value: 'full', label: 'Vol' },
  { value: 'left', label: 'Links' },
  { value: 'right', label: 'Rechts' },
];

const lockTypeOptions: SelectOption[] = [
  { value: '', label: '— geen —' },
  { value: 'sequential', label: 'Opeenvolgend' },
  { value: 'unlocked', label: 'Ontgrendeld' },
];

const mediaCompletionOptions: SelectOption[] = [
  { value: 'play', label: 'Bij afspelen' },
  { value: 'ended', label: 'Na afloop' },
  { value: 'percentPlayed', label: 'Percentage' },
  { value: 'inview', label: 'In beeld' },
];

type PreviewTitleTarget = 'page' | 'article' | 'block' | 'component';

const previewTitleTargets: ReadonlyArray<{
  key: PreviewTitleTarget;
  label: string;
  selectorPrefix: string;
}> = [
  { key: 'page', label: 'Pagina titel', selectorPrefix: 'page' },
  { key: 'article', label: 'Artikel titel', selectorPrefix: 'article' },
  { key: 'block', label: 'Block titel', selectorPrefix: 'block' },
  { key: 'component', label: 'Component titel', selectorPrefix: 'component' },
];

function getFieldDefs(collection: AdaptCollectionKey, record: JsonObject): PropTab[] {
  if (collection === 'contentObjects') {
    const progressFields: FieldDef[] = [];
    if (record._pageLevelProgress && typeof record._pageLevelProgress === 'object') {
      progressFields.push(
        field('toggle', '_pageLevelProgress._isEnabled', 'Voortgang ingeschakeld'),
        field('toggle', '_pageLevelProgress._showPageCompletion', 'Toon pagina-afronding'),
        field('toggle', '_pageLevelProgress._isCompletionIndicatorEnabled', 'Toon voltooiingsindicator'),
        field('toggle', '_pageLevelProgress._excludeAssessments', 'Sluit toetsen uit'),
      );
    }
    return [
      {
        id: 'content', label: 'Inhoud', fields: [
          field('text', 'title', 'Titel'),
          field('text', 'displayTitle', 'Weergavetitel'),
          field('text', 'subtitle', 'Ondertitel'),
          field('richtext', 'body', 'Tekst (body)'),
          field('richtext', 'pageBody', 'Paginatekst'),
          field('text', 'instruction', 'Instructie'),
          field('text', 'linkText', 'Linktekst'),
          field('text', 'duration', 'Duur'),
        ],
      },
      {
        id: 'settings', label: 'Instellingen', fields: [
          field('toggle', '_isOptional', 'Optioneel'),
          field('toggle', '_isAvailable', 'Beschikbaar'),
          field('toggle', '_isHidden', 'Verborgen'),
          field('number', '_requireCompletionOf', 'Vereiste onderdelen', { min: -1 }),
          field('select', '_lockType', 'Vergrendeling', { options: lockTypeOptions }),
          field('text', '_classes', 'CSS klassen'),
        ],
      },
      ...( progressFields.length > 0
        ? [{ id: 'progress', label: 'Voortgang', fields: progressFields }]
        : []
      ),
    ];
  }

  if (collection === 'articles') {
    return [
      {
        id: 'content', label: 'Inhoud', fields: [
          field('text', 'title', 'Titel'),
          field('text', 'displayTitle', 'Weergavetitel'),
          field('text', 'subtitle', 'Ondertitel'),
          field('richtext', 'body', 'Tekst (body)'),
        ],
      },
      {
        id: 'settings', label: 'Instellingen', fields: [
          field('text', '_classes', 'CSS klassen'),
        ],
      },
    ];
  }

  if (collection === 'blocks') {
    const animFields: FieldDef[] = [];
    if (record._onScreen && typeof record._onScreen === 'object') {
      animFields.push(
        field('toggle', '_onScreen._isEnabled', 'Animatie ingeschakeld'),
        field('number', '_onScreen._percentInviewVertical', '% in beeld', { min: 0 }),
        field('text', '_onScreen._animationName', 'Animatienaam'),
        field('text', '_onScreen._animationDelay', 'Vertraging'),
        field('text', '_onScreen._animationRepetition', 'Herhaling'),
        field('text', '_onScreen._animationSpeed', 'Snelheid'),
      );
    }
    return [
      {
        id: 'content', label: 'Inhoud', fields: [
          field('text', 'title', 'Titel'),
          field('text', 'displayTitle', 'Weergavetitel'),
          field('richtext', 'body', 'Tekst (body)'),
        ],
      },
      {
        id: 'settings', label: 'Instellingen', fields: [
          field('select', '_layout', 'Lay-out', { options: layoutOptions }),
          field('toggle', '_isOptional', 'Optioneel'),
          field('toggle', '_isAvailable', 'Beschikbaar'),
          field('text', '_classes', 'CSS klassen'),
        ],
      },
      ...( animFields.length > 0
        ? [{ id: 'animation', label: 'Animatie', fields: animFields }]
        : []
      ),
    ];
  }

  if (collection === 'components') {
    const componentType = typeof record._component === 'string' ? record._component : '';
    const tabs: PropTab[] = [
      {
        id: 'content', label: 'Inhoud', fields: [
          field('text', 'title', 'Titel'),
          field('text', 'displayTitle', 'Weergavetitel'),
          field('text', 'instruction', 'Instructie'),
          field('richtext', 'body', 'Tekst (body)'),
        ],
      },
      {
        id: 'settings', label: 'Instellingen', fields: [
          field('select', '_layout', 'Lay-out', { options: layoutOptions }),
          field('toggle', '_isEnabled', 'Ingeschakeld'),
          field('text', '_classes', 'CSS klassen'),
        ],
      },
    ];
    if (componentType === 'media' && record._media && typeof record._media === 'object') {
      tabs.push({
        id: 'media', label: 'Media', fields: [
          field('url', '_media.mp4', 'MP4 video'),
          field('url', '_media.mp3', 'MP3 audio'),
          field('url', '_media.poster', 'Posterafbeelding'),
          field('select', '_media._setCompletionOn', 'Voltooiing bij', { options: mediaCompletionOptions }),
        ],
      });
    }
    if (record._graphic && typeof record._graphic === 'object') {
      tabs.push({
        id: 'graphic', label: 'Afbeelding', fields: [
          field('url', '_graphic.src', 'Afbeelding (src)'),
          field('text', '_graphic.alt', 'Alt-tekst'),
        ],
      });
    }
    if (record._feedback && typeof record._feedback === 'object') {
      tabs.push({
        id: 'feedback', label: 'Feedback', fields: [
          field('richtext', '_feedback.correct', 'Correct'),
          field('richtext', '_feedback.incorrect', 'Onjuist'),
          field('richtext', '_feedback.partlyCorrect', 'Gedeeltelijk correct'),
        ],
      });
    }
    if (record._transcript && typeof record._transcript === 'object') {
      tabs.push({
        id: 'transcript', label: 'Transcript', fields: [
          field('toggle', '_transcript._inlineTranscript', 'Inline transcript'),
          field('toggle', '_transcript._setCompletionOnView', 'Voltooiing bij bekijken'),
          field('richtext', '_transcript.inlineTranscriptBody', 'Transcripttekst'),
        ],
      });
    }
    return tabs;
  }

  // course or unknown — minimal
  return [
    {
      id: 'content', label: 'Inhoud', fields: [
        field('text', 'title', 'Titel'),
        field('text', 'displayTitle', 'Weergavetitel'),
        field('richtext', 'body', 'Tekst (body)'),
        field('text', 'description', 'Beschrijving'),
      ],
    },
  ];
}

const editableFieldNameMatcher = /title|displaytitle|subtitle|pagebody|body|instruction|text|question|feedback|src|alt|label|caption|description|placeholder|ariaquestion|ariascalename|labelstart|labelend|scalestepprefix|scalestepsuffix|buttontext|correctness/i;
const blockedLeafFieldMatcher = /^(_id|_type|_component|_parentid|_trackingid|_layout|_classes|_htmlclasses|_arialevel|_attempts|_questionweight|_recordinteraction|_scalestart|_scaleend|_scalestep|_correctanswer|_correctrange|_percentinviewvertical|_animationname|_animationdelay|_animationrepetition|_animationspeed)$/i;
const blockedBranchMatcher = /^(_onscreen|_tutor|_mentor|_assessment|_pagelevelprogress|_randomisation|_banks|_questions)$/i;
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

function replaceTextNodes(root: Node, oldText: string, newText: string): number {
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

  return matches.length;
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

  // Skip empty values — no point injecting blank content, and it avoids
  // accidentally wiping a slot that Adapt already rendered with real content.
  if (!value.trim()) {
    return false;
  }

  // Skip raw handlebars templates to avoid showing unresolved placeholders in the preview.
  if (/\{\{[^{}]+\}\}/.test(value)) {
    return false;
  }

  // Avoid settings/meta branches like _tutor/_buttons/etc. while still allowing common content containers.
  const steps = parsePath(normalizedPath).filter((step): step is string => typeof step === 'string');
  const allowedUnderscoreBranches = new Set(['_items', '_graphic', '_feedback', '_buttons', '_transcript', '_media', '_audio', '_video']);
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

/**
 * Determines the Adapt BEM prefix for a record root element.
 * Returns e.g. 'article', 'block', 'component', 'page' or 'component' as fallback.
 */
function getAdaptPrefix(root: HTMLElement): string {
  const classes = typeof root.className === 'string' ? root.className : '';
  for (const prefix of ['article', 'block', 'component', 'page']) {
    if (classes.split(/\s+/).includes(prefix)) {
      return prefix;
    }
  }
  // Try data-adapt-id prefix letter: a=article, b=block, c=component, co=contentObject
  const adaptId = root.getAttribute('data-adapt-id') ?? '';
  if (adaptId.startsWith('a-') || adaptId.startsWith('a-')) return 'article';
  if (adaptId.startsWith('b-')) return 'block';
  if (adaptId.startsWith('c-') && !adaptId.startsWith('co-')) return 'component';
  return 'component';
}

/**
 *  b Some Adapt themes render `<div class="article__title">text</div>` without the
 * expected `.article__title-inner` wrapper that all the custom CSS targets.
 * This function wraps bare text nodes / inline children into the inner div so the
 * theme's CSS (background, color, padding) is applied correctly in the preview.
 */
function normalizeAdaptTitleInners(doc: Document): void {
  const prefixes = ['article', 'block', 'component', 'page'];
  const slots = ['title', 'subtitle', 'body'];
  for (const prefix of prefixes) {
    for (const slot of slots) {
      const outerSel = `.${prefix}__${slot}`;
      const innerSel = `.${prefix}__${slot}-inner`;
      doc.querySelectorAll(outerSel).forEach((outer) => {
        // Skip if inner wrapper already exists
        if (outer.querySelector(innerSel)) return;
        // Skip if the outer element is empty
        const html = outer.innerHTML.trim();
        if (!html) return;
        // Wrap existing content in the inner element
        const inner = doc.createElement('div');
        inner.className = `${prefix}__${slot}-inner${slot === 'title' ? ' js-heading' : ''}`;
        inner.innerHTML = outer.innerHTML;
        outer.innerHTML = '';
        outer.appendChild(inner);
      });
    }
  }
}

/**
 * Finds the inner content element (e.g. `.article__title-inner`) for a BEM field,
 * or creates the full BEM structure and injects it if it does not yet exist in the DOM.
 * Adapt uses `{{#if displayTitle}}` in its Handlebars templates, so the element is
 * absent from the DOM when the field was originally empty.
 */
function findOrCreateAdaptFieldElement(
  targetRoot: HTMLElement,
  prefix: string,
  slot: string, // 'title' | 'body' | 'instruction' | 'subtitle'
): HTMLElement {
  // Try the -inner element first (where Adapt puts the actual text)
  const innerSel = `.${prefix}__${slot}-inner`;
  const existing = targetRoot.querySelector(innerSel);
  if (existing) {
    return existing as HTMLElement;
  }

  // Not found — inject the full BEM structure.
  // Adapt template pattern:
  //   <div class="{prefix}__{slot}">
  //     <div class="{prefix}__{slot}-inner[ js-heading]"></div>
  //   </div>
  const isHeading = slot === 'title';
  const inner = targetRoot.ownerDocument.createElement('div');
  inner.className = `${prefix}__${slot}-inner${isHeading ? ' js-heading' : ''}`;

  const outer = targetRoot.ownerDocument.createElement('div');
  outer.className = `${prefix}__${slot}`;
  outer.appendChild(inner);

  // Insert into {prefix}__header-inner for title/subtitle, or {prefix}__inner for body/instruction
  const isHeaderSlot = slot === 'title' || slot === 'subtitle';

  if (isHeaderSlot) {
    let headerInner = targetRoot.querySelector(`.${prefix}__header-inner`) as HTMLElement | null;
    if (!headerInner) {
      headerInner = targetRoot.ownerDocument.createElement('div');
      headerInner.className = `${prefix}__header-inner`;

      let header = targetRoot.querySelector(`.${prefix}__header`) as HTMLElement | null;
      if (!header) {
        header = targetRoot.ownerDocument.createElement('div');
        header.className = `${prefix}__header`;

        // Insert before {prefix}__inner (the blocks/children container)
        const innerWrap = targetRoot.querySelector(`.${prefix}__inner`) ?? targetRoot.firstElementChild;
        if (innerWrap) {
          targetRoot.insertBefore(header, innerWrap);
        } else {
          targetRoot.appendChild(header);
        }
      }
      header.appendChild(headerInner);
    }
    // title goes first, subtitle after title
    if (slot === 'subtitle') {
      headerInner.appendChild(outer);
    } else {
      headerInner.insertBefore(outer, headerInner.firstChild);
    }
  } else {
    // body / instruction: append to {prefix}__header-inner if it exists, else to targetRoot
    const headerInner = targetRoot.querySelector(`.${prefix}__header-inner`);
    if (headerInner) {
      headerInner.appendChild(outer);
    } else {
      targetRoot.appendChild(outer);
    }
  }

  return inner;
}

function applyPreviewFieldUpdate(targetRoot: HTMLElement, fieldPath: string, newValue: string): boolean {
  const key = getLastPathKey(fieldPath).toLowerCase();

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

  // Map key to Adapt BEM slot name
  const slot =
    key === 'displaytitle' || /^title$|label|caption/.test(key)
      ? 'title'
      : key === 'subtitle'
      ? 'subtitle'
      : /instruction/.test(key)
      ? 'instruction'
      : /body|text|question|feedback/.test(key)
      ? 'body'
      : null;

  if (!slot) {
    return false;
  }

  const prefix = getAdaptPrefix(targetRoot);

  // Try broad selectors first (covers existing elements and non-standard themes)
  const broadSelectors: Record<string, string> = {
    title: [
      `.${prefix}__title-inner`, `.${prefix}__title`,
    ].join(', '),
    subtitle: [
      `.${prefix}__subtitle-inner`, `.${prefix}__subtitle`,
      '[class*="__subtitle"]',
    ].join(', '),
    instruction: [
      `.${prefix}__instruction-inner`, `.${prefix}__instruction`,
      '[class*="__instruction"]',
    ].join(', '),
    body: [
      `.${prefix}__body-inner`, `.${prefix}__body`,
      '[class*="__body"]',
    ].join(', '),
  };

  const found = getHtmlElementFromUnknown(targetRoot.querySelector(broadSelectors[slot]));

  // Title visibility must mirror Adapt's template rules exactly.
  // Only create a missing title slot when displayTitle is explicitly set.
  if (slot === 'title' && !found) {
    const canCreateTitleFromDisplayTitle = key === 'displaytitle' && !!newValue.trim();
    if (!canCreateTitleFromDisplayTitle) {
      return false;
    }
  }

  // For non-title fields, use the found element or inject one when Adapt omitted it.
  const target = found ?? findOrCreateAdaptFieldElement(targetRoot, prefix, slot);

  target.innerHTML = newValue;
  return true;
}

function shouldReloadPreviewForField(fieldPath: string): boolean {
  const key = getLastPathKey(fieldPath).toLowerCase();
  return key === 'title' || key === 'displaytitle';
}

function hasLinkedDisplayTitle(
  record: JsonObject | null | undefined,
  nodeId: string,
  unlinkedDisplayTitleIds: Set<string>,
): boolean {
  if (!record || !nodeId || unlinkedDisplayTitleIds.has(nodeId)) {
    return false;
  }

  const displayTitle = getHtmlText(getPathValue(record, 'displayTitle')).trim();
  const title = getHtmlText(getPathValue(record, 'title')).trim();

  return !!displayTitle && displayTitle === title;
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

  const findTitleField = (): string =>
    findBy(/^displaytitle$/) ?? findBy(/^title$/) ?? fieldPaths[0];

  if (isTitle) {
    return findTitleField();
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

  let bestMatchPath: string | null = null;
  let bestMatchScore = 0;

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
      if (getLastPathKey(path).toLowerCase() === 'displaytitle') {
        score += 0.01;
      }
      if (!bestMatchPath || score > bestMatchScore) {
        bestMatchPath = path;
        bestMatchScore = score;
      }
    }
  });

  return bestMatchPath;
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
  // Always default to split: dock stays to the right of the preview.
  return 'split';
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
  const previewReloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [pkg, setPkg] = useState<AdaptPackageData | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [selectedFieldPath, setSelectedFieldPath] = useState<string>('');
  const [tinyValue, setTinyValue] = useState<string>('');
  const [exportName, setExportName] = useState<string>('officiele-export.zip');
  const [, setStatusMessage] = useState<string>(
    'Kies in de viewer een e-learning en start daarna bewerken.',
  );
  const [, setErrorMessage] = useState<string>('');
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
  const [expandedPageId, setExpandedPageId] = useState<string>('');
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
  const [activePropsTab, setActivePropsTab] = useState<string>('content');
  const [showPreviewSettings, setShowPreviewSettings] = useState<boolean>(false);
  const [previewTitleSizesPx, setPreviewTitleSizesPx] = useState<Record<PreviewTitleTarget, string>>({
    page: '',
    article: '',
    block: '',
    component: '',
  });
  const previewSettingsRef = useRef<HTMLDivElement | null>(null);
  const [showExportPopover, setShowExportPopover] = useState<boolean>(false);
  const exportPopoverRef = useRef<HTMLDivElement | null>(null);
  // nodeIds where displayTitle has been explicitly unlinked from title
  const [unlinkedDisplayTitleIds, setUnlinkedDisplayTitleIds] = useState<Set<string>>(new Set());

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

  // Ancestor chain for breadcrumb and node-context header: from page down to selected node
  const selectedNodeAncestors = useMemo<EditorNode[]>(() => {
    if (!selectedNode) {
      return [];
    }

    const chain: EditorNode[] = [];

    if (selectedNode.collection === 'contentObjects') {
      chain.push(selectedNode);
    } else if (selectedNode.collection === 'articles') {
      const page = selectedNode.parentId
        ? pageNodes.find((n) => n.recordId === selectedNode.parentId) ?? null
        : null;
      if (page) chain.push(page);
      chain.push(selectedNode);
    } else if (selectedNode.collection === 'blocks') {
      const article = selectedNode.parentId ? articleByRecordId.get(selectedNode.parentId) ?? null : null;
      const page = article?.parentId ? pageNodes.find((n) => n.recordId === article.parentId) ?? null : null;
      if (page) chain.push(page);
      if (article) chain.push(article);
      chain.push(selectedNode);
    } else if (selectedNode.collection === 'components') {
      const block = selectedNode.parentId ? blockByRecordId.get(selectedNode.parentId) ?? null : null;
      const article = block?.parentId ? articleByRecordId.get(block.parentId) ?? null : null;
      const page = article?.parentId ? pageNodes.find((n) => n.recordId === article.parentId) ?? null : null;
      if (page) chain.push(page);
      if (article) chain.push(article);
      if (block) chain.push(block);
      chain.push(selectedNode);
    }

    return chain;
  }, [articleByRecordId, blockByRecordId, pageNodes, selectedNode]);

  const propsTabs = useMemo<PropTab[]>(
    () => (selectedNode && selectedRecord ? getFieldDefs(selectedNode.collection, selectedRecord) : []),
    [selectedNode, selectedRecord],
  );

  const activeTab = useMemo(
    () => propsTabs.find((t) => t.id === activePropsTab) ?? propsTabs[0] ?? null,
    [activePropsTab, propsTabs],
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
    if (!showPreviewSettings) {
      return;
    }

    function handleOutsideClick(event: MouseEvent): void {
      const target = event.target as Node | null;
      if (previewSettingsRef.current && !previewSettingsRef.current.contains(target)) {
        setShowPreviewSettings(false);
      }
    }

    document.addEventListener('mousedown', handleOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [showPreviewSettings]);

  useEffect(() => {
    if (!showExportPopover) {
      return;
    }

    function handleExportOutsideClick(event: MouseEvent): void {
      const target = event.target as Node | null;
      if (exportPopoverRef.current && !exportPopoverRef.current.contains(target)) {
        setShowExportPopover(false);
      }
    }

    document.addEventListener('mousedown', handleExportOutsideClick);
    return () => {
      document.removeEventListener('mousedown', handleExportOutsideClick);
    };
  }, [showExportPopover]);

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
      setExpandedPageId(firstPage);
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
        [selectedNode.recordId as string]: true,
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
        setExpandedPageId('');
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
        setExpandedPageId('');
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
  ): boolean {
    const frame = previewFrameRef.current;
    const doc = frame?.contentDocument;

    if (!doc || !doc.body) {
      return false;
    }

    if (recordId) {
      const recordRoot = findPreviewRecordRoot(doc, recordId);
      if (recordRoot && applyPreviewFieldUpdate(recordRoot, fieldPath, newValue)) {
        return true;
      }
    }

    // Text-node fallback: walk text nodes and replace exact matches.
    // (Intentionally avoid innerHTML replace — it destroys iframe event listeners.)
    const oldText = stripHtml(oldValue).trim();
    const newText = stripHtml(newValue);

    if (!oldText) {
      return false;
    }

    return replaceTextNodes(doc.body, oldText, newText) > 0;
  }

  function schedulePreviewReload(delayMs = 900): void {
    if (previewReloadTimerRef.current !== null) {
      clearTimeout(previewReloadTimerRef.current);
    }
    previewReloadTimerRef.current = setTimeout(() => {
      previewReloadTimerRef.current = null;
      setIsPreviewNavigating(true);
      setLivePreviewToken(Date.now());
    }, delayMs);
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
      if (shouldReloadPreviewForField(path)) {
        schedulePreviewReload(0);
        return;
      }

      const didUpdate = syncLivePreview(oldValue, value, path, selectedNode?.recordId ?? null);
      if (!didUpdate) {
        schedulePreviewReload();
      }
    }
  }

  function handleTinyEditorChange(nextValue: string): void {
    setTinyValue(nextValue);

    if (!selectedFieldPath || busy || !pkg) {
      return;
    }

    handleFieldChange(selectedFieldPath, nextValue);
  }

  /**
   * Handles non-string field changes (boolean, number, or plain text without TinyMCE).
   * Writes directly into pkg via writeFieldAtPath and persists the draft.
   */
  function handlePropFieldChange(path: string, value: string | boolean | number): void {
    if (!selectedNode || !pkg || !selectedRecord) {
      return;
    }

    const oldValue = typeof value === 'string'
      ? getHtmlText(getPathValue(selectedRecord, path))
      : '';

    // When title changes and displayTitle is still linked, mirror the value.
    const isLinkedTitle =
      path === 'title' &&
      typeof value === 'string' &&
      hasLinkedDisplayTitle(selectedRecord, selectedNode.id, unlinkedDisplayTitleIds);

    updateSelectedRecord((record) => {
      writeFieldAtPath(record, path, value);
      if (isLinkedTitle) {
        writeFieldAtPath(record, 'displayTitle', value);
      }
    });

    if (typeof value === 'string' && livePreviewSrc) {
      if (shouldReloadPreviewForField(path) || isLinkedTitle) {
        schedulePreviewReload(0);
        return;
      }

      const didUpdate = syncLivePreview(oldValue, value, path, selectedNode.recordId ?? null);
      if (!didUpdate) {
        schedulePreviewReload();
      }
      // Also sync displayTitle when linked
      if (isLinkedTitle) {
        const didUpdateDisplay = syncLivePreview(oldValue, value, 'displayTitle', selectedNode.recordId ?? null);
        if (!didUpdateDisplay) {
          schedulePreviewReload();
        }
      }
    }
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

    if (shouldReloadPreviewForField(preferredField)) {
      schedulePreviewReload(0);
    } else {
      syncLivePreview(oldValue, nextValue, preferredField, node.recordId);
    }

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

      // displayTitle is only rendered when explicitly set — no fallback to title.
      // This mirrors the rule: show a title in preview only when displayTitle has a value.
      const displayTitleRaw = getHtmlText(getPathValue(record, 'displayTitle'));

      const editablePaths = collectEditableStringFields(record);
      editablePaths.forEach((path) => {
        const key = getLastPathKey(path).toLowerCase();

        // title and displayTitle are handled separately below; skip them here.
        if (key === 'title' || key === 'displaytitle') {
          return;
        }

        const value = getHtmlText(getPathValue(record, path));
        if (!shouldApplyDraftFieldToPreview(path, value)) {
          return;
        }

        applyPreviewFieldUpdate(recordRoot, path, value);
      });

      // Inject displayTitle only when it is explicitly filled.
      // An empty displayTitle means: do not show any title in the preview.
      if (displayTitleRaw.trim()) {
        applyPreviewFieldUpdate(recordRoot, 'displayTitle', displayTitleRaw);
      }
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
      setExpandedPageId(targetPageId);
    }

    if (node.recordId) {
      const delay = didNavigate ? 260 : 0;
      window.setTimeout(() => {
        scrollPreviewToRecordId(node.recordId as string);
      }, delay);
    }
  }

  function handlePageToggle(pageNode: EditorNode): void {
    const pageId = pageNode.recordId;
    if (!pageId) {
      return;
    }

    if (expandedPageId === pageId) {
      setExpandedPageId('');
    } else {
      handleTreeNodeSelect(pageNode);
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
      normalizeAdaptTitleInners(doc);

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
      let style = doc.getElementById(styleId) as HTMLStyleElement | null;
      if (!style) {
        style = doc.createElement('style');
        style.id = styleId;
        doc.head.appendChild(style);
      }

      const titleSizeCss = previewTitleTargets
        .map(({ key, selectorPrefix }) => {
          const parsedSize = Number(previewTitleSizesPx[key]);
          const hasCustomSize = Number.isFinite(parsedSize) && parsedSize >= 12;
          if (!hasCustomSize) {
            return '';
          }

          const clampedSize = Math.round(Math.min(96, Math.max(12, parsedSize)));
          return `
            .${selectorPrefix}__title,
            .${selectorPrefix}__title-inner {
              font-size: ${clampedSize}px !important;
              line-height: 1.2 !important;
            }
          `;
        })
        .join('\n');

      const selectionCss = previewSelectEnabled
        ? `
          [data-adapt-id] { cursor: pointer; }
          [data-adapt-id]:hover { outline: 2px solid rgba(6, 123, 194, 0.35); outline-offset: 2px; }
        `
        : '';

      style.textContent = `
        ${selectionCss}
        .editor-inline-editing { outline: 2px solid rgba(6, 123, 194, 0.75) !important; }
        .editor-scroll-focus { outline: 3px solid rgba(6, 123, 194, 0.85) !important; outline-offset: 3px; }
        ${titleSizeCss}
      `;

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

      // Watch for Adapt content that renders after the load event (hash-navigation, async templates).
      // Both applyDraftValuesToPreview (injects title/body values into new DOM nodes) and
      // normalizeAdaptTitleInners (wraps bare text in .article__title-inner) must run after Adapt renders.
      let normDebounceTimer: ReturnType<typeof setTimeout> | null = null;
      const mutObserver = new MutationObserver(() => {
        if (normDebounceTimer !== null) clearTimeout(normDebounceTimer);
        normDebounceTimer = setTimeout(() => {
          normDebounceTimer = null;
          applyDraftValuesToPreview(doc);
          normalizeAdaptTitleInners(doc);
        }, 80);
      });
      mutObserver.observe(doc.body, { childList: true, subtree: true });

      previewCleanupRef.current = () => {
        doc.removeEventListener('pointerdown', pointerDownHandler, true);
        doc.removeEventListener('click', clickHandler, true);
        doc.removeEventListener('dblclick', doubleClickHandler, true);
        mutObserver.disconnect();
        if (normDebounceTimer !== null) {
          clearTimeout(normDebounceTimer);
          normDebounceTimer = null;
        }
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
    // applyDraftValuesToPreview, handlePreviewInlineCommit, handlePreviewSelection are stable
    // per-render closures — adding them would cause an infinite rebind loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [knownRecordIds, livePreviewSrc, nodeByRecordId, pkg, previewSelectEnabled, previewTitleSizesPx]);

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
      <main className="editor-layout">
        <aside className="panel panel-nav editor-sidebar">
          <div className="sidebar-header">
            <button type="button" className="ghost-button sidebar-back-btn" onClick={handleBackToViewer}>
              ← Terug
            </button>
            <span className="sidebar-header-pkg" title={selectedPackage?.name ?? ''}>
              {selectedPackage ? selectedPackage.name : 'Geen pakket'}
            </span>
          </div>

          <div className="sidebar-body">
          <section className="panel-section tree-section">
            <label className="tree-filter-field" htmlFor="treeFilterInput">
              <span className="tree-filter-label">Zoek in structuur</span>
              <input
                id="treeFilterInput"
                value={treeFilterInput}
                onChange={(event) => setTreeFilterInput(event.target.value)}
                placeholder="Zoek op titel of id"
                disabled={!pkg}
              />
            </label>
            <div className="tree-root" role="tree" aria-label="Cursusstructuur">
              {pageNodes.map((pageNode) => {
                const pageId = pageNode.recordId;
                if (!pageId) {
                  return null;
                }

                const pageOpen = expandedPageId === pageId;

                return (
                  <div
                    key={pageNode.id}
                    className="tree-node"
                    role="treeitem"
                    aria-expanded={pageOpen}
                    aria-selected={selectedNode?.id === pageNode.id}
                  >
                    <button
                      type="button"
                      className={`tree-row tree-row-page ${selectedNode?.id === pageNode.id ? 'tree-row-selected' : ''}`}
                      onClick={() => handlePageToggle(pageNode)}
                    >
                      <span
                        className={`tree-chevron ${pageOpen ? 'tree-chevron-open' : ''}`}
                        aria-hidden="true"
                      />
                      <span className="tree-type-chip tree-type-page">P</span>
                      <span className="tree-node-label">{pageNode.label}</span>
                    </button>

                    {pageOpen ? (
                      <div className="tree-children" role="group">
                        {filteredArticleBranches.length === 0 && !treeFilterQuery ? (
                          <p className="muted">Geen artikelen in deze pagina.</p>
                        ) : null}
                        {filteredArticleBranches.length === 0 && treeFilterQuery ? (
                          <p className="muted">Geen resultaten voor deze zoekterm.</p>
                        ) : null}
                        {filteredArticleBranches.map((articleBranch) => {
                          const articleNode = articleBranch.articleNode;
                          const articleId = articleNode.recordId;
                          if (!articleId) {
                            return null;
                          }

                          const articleOpen = treeFilterQuery
                            ? true
                            : (expandedArticleIds[articleId] ?? true);

                          return (
                            <div
                              key={articleNode.id}
                              className="tree-node"
                              role="treeitem"
                              aria-expanded={articleOpen}
                              aria-selected={selectedNode?.id === articleNode.id}
                            >
                              <button
                                type="button"
                                className={`tree-row tree-row-article ${selectedNode?.id === articleNode.id ? 'tree-row-selected' : ''}`}
                                onClick={() => {
                                  setExpandedArticleIds((current) => ({
                                    ...current,
                                    [articleId]: !(current[articleId] ?? true),
                                  }));
                                  handleTreeNodeSelect(articleNode);
                                }}
                              >
                                <span
                                  className={`tree-chevron ${articleOpen ? 'tree-chevron-open' : ''}`}
                                  aria-hidden="true"
                                />
                                <span className="tree-type-chip tree-type-article">A</span>
                                <span className="tree-node-label">{articleNode.label}</span>
                              </button>

                              {articleOpen ? (
                                <div className="tree-children" role="group">
                                  {articleBranch.blocks.length === 0 ? (
                                    <p className="muted">Geen blocks in dit artikel.</p>
                                  ) : null}
                                  {articleBranch.blocks.map((blockBranch) => {
                                    const blockNode = blockBranch.blockNode;
                                    const blockId = blockNode.recordId;
                                    if (!blockId) {
                                      return null;
                                    }

                                    const blockOpen = treeFilterQuery
                                      ? true
                                      : (expandedBlockIds[blockId] ?? false);

                                    return (
                                      <div
                                        key={blockNode.id}
                                        className="tree-node"
                                        role="treeitem"
                                        aria-expanded={blockOpen}
                                        aria-selected={selectedNode?.id === blockNode.id}
                                      >
                                        <button
                                          type="button"
                                          className={`tree-row tree-row-block ${selectedNode?.id === blockNode.id ? 'tree-row-selected' : ''}`}
                                          onClick={() => {
                                            setExpandedBlockIds((current) => ({
                                              ...current,
                                              [blockId]: !(current[blockId] ?? false),
                                            }));
                                            handleTreeNodeSelect(blockNode);
                                          }}
                                        >
                                          <span
                                            className={`tree-chevron ${blockOpen ? 'tree-chevron-open' : ''}`}
                                            aria-hidden="true"
                                          />
                                          <span className="tree-type-chip tree-type-block">B</span>
                                          <span className="tree-node-label">{blockNode.label}</span>
                                        </button>

                                        {blockOpen ? (
                                          <div className="tree-children" role="group">
                                            {blockBranch.components.length === 0 ? (
                                              <p className="muted">Geen componenten in dit block.</p>
                                            ) : null}
                                            {blockBranch.components.map((componentNode) => (
                                              <button
                                                key={componentNode.id}
                                                type="button"
                                                role="treeitem"
                                                aria-selected={selectedNode?.id === componentNode.id}
                                                className={`tree-row tree-row-component tree-row-leaf ${selectedNode?.id === componentNode.id ? 'tree-row-selected' : ''}`}
                                                onClick={() => handleTreeNodeSelect(componentNode)}
                                              >
                                                <span className="tree-chevron-spacer" aria-hidden="true" />
                                                <span className="tree-type-chip tree-type-component">C</span>
                                                <span className="tree-node-label">{componentNode.label}</span>
                                              </button>
                                            ))}
                                          </div>
                                        ) : null}
                                      </div>
                                    );
                                  })}
                                </div>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              {pageNodes.length === 0 ? (
                <p className="muted">Geen pagina's gevonden in dit pakket.</p>
              ) : null}
            </div>
          </section>
          </div>

          <div className="sidebar-footer" ref={exportPopoverRef}>
            {showExportPopover ? (
              <div className="sidebar-export-popover">
                <p className="sidebar-export-popover-title">Officiële export</p>
                <label className="sidebar-export-label" htmlFor="exportNameInput">
                  Bestandsnaam
                </label>
                <input
                  id="exportNameInput"
                  className="sidebar-export-input"
                  value={exportName}
                  onChange={(event) => setExportName(event.target.value)}
                  disabled={!pkg || busy}
                />
                <button
                  type="button"
                  className="sidebar-export-confirm-btn"
                  onClick={() => { void handleOfficialExport(); setShowExportPopover(false); }}
                  disabled={!pkg || busy || !officialExportReady}
                >
                  Maak officieel exportbestand
                </button>
              </div>
            ) : null}
            {hasPendingPersist ? (
              <p className="sidebar-pending-note">Wijzigingen worden opgeslagen bij verlaten.</p>
            ) : null}
            <div className="sidebar-footer-actions">
              <button
                type="button"
                className={`ghost-button sidebar-export-btn${showExportPopover ? ' sidebar-export-btn-active' : ''}`}
                onClick={() => setShowExportPopover((v) => !v)}
                disabled={!pkg || busy || !officialExportReady}
                title={!officialExportReady ? 'Klik eerst op \'Klaar met bewerken\'' : undefined}
              >
                ↓ Exporteer
              </button>
              <button
                type="button"
                className="sidebar-done-btn"
                onClick={handleMarkReadyForOfficialExport}
                disabled={!pkg || busy}
              >
                Klaar met bewerken
              </button>
            </div>
          </div>
        </aside>

        <section
          ref={workspaceRef}
          className="panel player-panel editor-workspace editor-workspace-split"
          style={splitLayoutStyle}
        >
          <section className="panel-section editor-preview-shell">
            <div className="preview-shell-topbar">
              <div className="preview-shell-left">
                <span className="preview-shell-title">Live e-learning preview</span>
                <div className={`preview-mode-badge ${previewSelectEnabled ? 'active' : 'inactive'}`}>
                  <span className="preview-mode-dot" aria-hidden="true" />
                  {previewSelectEnabled ? 'Selectie aan' : 'Selectie uit'}
                </div>
                {isPreviewNavigating ? <span className="preview-loading-chip">Pagina laden…</span> : null}
              </div>
              <div className="preview-shell-actions" ref={previewSettingsRef}>
                <button
                  type="button"
                  className="ghost-button preview-settings-btn"
                  aria-label="Preview-instellingen"
                  aria-expanded={showPreviewSettings}
                  onClick={() => setShowPreviewSettings((v) => !v)}
                >
                  <svg width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true" focusable="false">
                    <path d="M10 12.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z" fill="currentColor"/>
                    <path fillRule="evenodd" clipRule="evenodd" d="M8.257 2.23a.75.75 0 0 1 .743-.23l.002.001.012.003a2.01 2.01 0 0 1 .228.077c.149.06.352.154.578.294.45.28.96.72 1.374 1.42l.1.17.19-.04c.386-.08.776-.12 1.16-.12.097 0 .194.003.29.008l.175.013.1-.148c.527-.78 1.19-1.13 1.696-1.285a2.01 2.01 0 0 1 .228-.054l.012-.002H14.952a.75.75 0 0 1 .7.48l.94 2.478a.75.75 0 0 1-.18.808l-.13.12.05.188c.1.389.15.789.15 1.191 0 .4-.05.8-.15 1.19l-.05.19.13.12a.75.75 0 0 1 .18.808l-.94 2.479a.75.75 0 0 1-.7.48h-.005l-.013-.001a2.01 2.01 0 0 1-.228-.054c-.505-.155-1.169-.505-1.696-1.285l-.1-.148-.175.013a5.507 5.507 0 0 1-.29.008c-.384 0-.774-.04-1.16-.12l-.19-.04-.1.17c-.414.7-.924 1.14-1.374 1.42a2.968 2.968 0 0 1-.578.294 2.01 2.01 0 0 1-.228.077l-.012.003-.002.001a.75.75 0 0 1-.743-.23L7.3 15.568a.75.75 0 0 1-.008-.83l.083-.133-.056-.186A5.508 5.508 0 0 1 7.15 13c0-.486.066-.96.169-1.419l.056-.186-.083-.133a.75.75 0 0 1 .008-.83l.957-1.43a.75.75 0 0 1 .743-.23l.002.001.012.002a2.01 2.01 0 0 1 .228.078c.149.059.352.153.578.293.45.28.96.72 1.374 1.42l.1.17.19-.04c.386-.08.776-.12 1.16-.12.097 0 .194.003.29.008l.175.013.1-.148c.527-.78 1.19-1.13 1.696-1.285a2.01 2.01 0 0 1 .228-.054l.012-.002H14.952" stroke="currentColor" strokeWidth="0"/>
                  </svg>
                  Instellingen
                </button>

                {showPreviewSettings ? (
                  <div className="preview-settings-dropdown">
                    <button
                      type="button"
                      className="preview-settings-item"
                      onClick={() => { handleRefreshLivePreview(); setShowPreviewSettings(false); }}
                      disabled={!livePreviewSrc || busy}
                    >
                      ↺ Herlaad preview
                    </button>
                    <button
                      type="button"
                      className="preview-settings-item"
                      onClick={() => { setPreviewSelectEnabled((c) => !c); }}
                      disabled={!livePreviewSrc || busy}
                    >
                      {previewSelectEnabled ? '○ Schakel selectie uit' : '● Schakel selectie in'}
                    </button>
                    <div className="preview-settings-divider" />
                    <div className="preview-settings-group">
                      <p className="preview-settings-group-label">Titelgrootte per niveau (px)</p>
                      {previewTitleTargets.map((target) => (
                        <div key={target.key} className="preview-settings-field">
                          <label className="preview-settings-field-label" htmlFor={`titleSize-${target.key}`}>
                            {target.label}
                          </label>
                          <input
                            id={`titleSize-${target.key}`}
                            className="preview-settings-input"
                            type="number"
                            min={12}
                            max={96}
                            step={1}
                            value={previewTitleSizesPx[target.key]}
                            disabled={!livePreviewSrc}
                            placeholder="Leeg = pakketstijl"
                            onChange={(event) => {
                              const nextRaw = event.currentTarget.value.trim();
                              if (!nextRaw) {
                                setPreviewTitleSizesPx((current) => ({
                                  ...current,
                                  [target.key]: '',
                                }));
                                return;
                              }
                              const parsed = Number(nextRaw);
                              if (!Number.isFinite(parsed)) {
                                return;
                              }
                              setPreviewTitleSizesPx((current) => ({
                                ...current,
                                [target.key]: String(Math.round(parsed)),
                              }));
                            }}
                          />
                        </div>
                      ))}
                      <p className="preview-settings-help">Leeg laten gebruikt de standaard thema-CSS.</p>
                    </div>
                    <button
                      type="button"
                      className="preview-settings-item"
                      onClick={() => { setShowDebugOverlay((c) => !c); }}
                      disabled={!livePreviewSrc}
                    >
                      {showDebugOverlay ? '○ Verberg debug-overlay' : '● Toon debug-overlay'}
                    </button>
                  </div>
                ) : null}
              </div>
            </div>

            {livePreviewSrc ? (
              <>
                {/* Breadcrumb above canvas */}
                {selectedNodeAncestors.length > 0 ? (
                  <nav className="canvas-breadcrumb" aria-label="Selectie-locatie">
                    {selectedNodeAncestors.map((ancestor, index) => (
                      <span key={ancestor.id} className="canvas-breadcrumb-item">
                        {index > 0 ? <span className="canvas-breadcrumb-sep" aria-hidden="true">›</span> : null}
                        <button
                          type="button"
                          className={`canvas-breadcrumb-btn ${index === selectedNodeAncestors.length - 1 ? 'canvas-breadcrumb-current' : ''}`}
                          onClick={() => handleTreeNodeSelect(ancestor)}
                        >
                          <span className={`tree-type-chip ${collectionChipClass[ancestor.collection]}`}>
                            {collectionChip[ancestor.collection]}
                          </span>
                          {ancestor.label}
                        </button>
                      </span>
                    ))}
                  </nav>
                ) : null}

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
              </>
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
                {/* Tabbed properties panel */}
                {selectedRecord && propsTabs.length > 0 ? (
                  <div className="props-panel">
                    {/* Tab strip */}
                    <div className="props-tab-strip" role="tablist" aria-label="Eigenschappen">
                      {propsTabs.map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          role="tab"
                          aria-selected={activeTab?.id === tab.id}
                          className={`props-tab ${activeTab?.id === tab.id ? 'props-tab-active' : ''}`}
                          onClick={() => setActivePropsTab(tab.id)}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    {/* Tab body */}
                    {activeTab ? (
                      <div className="props-tab-body" role="tabpanel">
                        {activeTab.fields.map((fieldDef) => {
                          const rawValue = selectedRecord
                            ? (getPathValue(selectedRecord, fieldDef.path) ?? null)
                            : null;

                          if (fieldDef.kind === 'toggle') {
                            const checked = typeof rawValue === 'boolean' ? rawValue : rawValue === 'true';
                            return (
                              <div key={fieldDef.path} className="props-field-row">
                                <label className="props-toggle-label">
                                  <span className="props-field-label">{fieldDef.label}</span>
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-checked={checked}
                                    className={`props-toggle ${checked ? 'props-toggle-on' : ''}`}
                                    disabled={busy}
                                    onClick={() => handlePropFieldChange(fieldDef.path, !checked)}
                                  >
                                    <span className="props-toggle-thumb" />
                                  </button>
                                </label>
                              </div>
                            );
                          }

                          if (fieldDef.kind === 'number') {
                            const numValue = typeof rawValue === 'number' ? rawValue : (rawValue !== null ? Number(rawValue) : '');
                            return (
                              <div key={fieldDef.path} className="props-field-row">
                                <label className="props-field-label" htmlFor={`pf-${fieldDef.path}`}>
                                  {fieldDef.label}
                                </label>
                                <input
                                  id={`pf-${fieldDef.path}`}
                                  key={`${selectedNode?.id ?? ''}-${fieldDef.path}`}
                                  type="number"
                                  className="props-input"
                                  defaultValue={numValue === '' ? '' : String(numValue)}
                                  min={fieldDef.min}
                                  disabled={busy}
                                  onBlur={(e) => handlePropFieldChange(fieldDef.path, Number(e.currentTarget.value))}
                                />
                              </div>
                            );
                          }

                          if (fieldDef.kind === 'select') {
                            const strValue = typeof rawValue === 'string' ? rawValue : '';
                            return (
                              <div key={fieldDef.path} className="props-field-row">
                                <label className="props-field-label" htmlFor={`pf-${fieldDef.path}`}>
                                  {fieldDef.label}
                                </label>
                                <select
                                  id={`pf-${fieldDef.path}`}
                                  className="props-select"
                                  value={strValue}
                                  disabled={busy}
                                  onChange={(e) => handlePropFieldChange(fieldDef.path, e.currentTarget.value)}
                                >
                                  {(fieldDef.options ?? []).map((opt) => (
                                    <option key={opt.value} value={opt.value}>{opt.label}</option>
                                  ))}
                                </select>
                              </div>
                            );
                          }

                          if (fieldDef.kind === 'richtext') {
                            const isActive = selectedFieldPath === fieldDef.path;
                            return (
                              <div key={fieldDef.path} className={`props-field-row props-richtext-row ${isActive ? 'props-richtext-active' : ''}`}>
                                <button
                                  type="button"
                                  className="props-richtext-trigger"
                                  onClick={() => {
                                    const value = typeof rawValue === 'string' ? rawValue : '';
                                    setSelectedFieldPath(fieldDef.path);
                                    setTinyValue(value);
                                  }}
                                  disabled={busy}
                                  aria-pressed={isActive}
                                >
                                  <span className="props-field-label">{fieldDef.label}</span>
                                  <span className="props-richtext-preview">
                                    {typeof rawValue === 'string' && rawValue.trim()
                                      ? rawValue.replace(/<[^>]*>/g, '').slice(0, 60) + (rawValue.length > 60 ? '…' : '')
                                      : <em>leeg</em>}
                                  </span>
                                  {isActive ? <span className="props-richtext-badge">Actief in editor</span> : <span className="props-richtext-edit-hint">Klik om te bewerken</span>}
                                </button>
                              </div>
                            );
                          }

                          // text / url
                          const strValue = typeof rawValue === 'string' ? rawValue : '';
                          const isDisplayTitle = fieldDef.path === 'displayTitle';
                          const nodeId = selectedNode?.id ?? '';

                          const titleValue = isDisplayTitle
                            ? (typeof getPathValue(selectedRecord ?? {}, 'title') === 'string'
                              ? (getPathValue(selectedRecord ?? {}, 'title') as string)
                              : '')
                            : '';
                          const isLinked = isDisplayTitle
                            ? hasLinkedDisplayTitle(selectedRecord ?? null, nodeId, unlinkedDisplayTitleIds)
                            : false;

                          // Only show the mirrored title value when a real explicit displayTitle
                          // exists and is treated as linked. Otherwise, show the literal field value.
                          const displayValue = isLinked ? titleValue : strValue;

                          return (
                            <div key={fieldDef.path} className="props-field-row">
                              <label className="props-field-label" htmlFor={`pf-${fieldDef.path}`}>
                                {fieldDef.label}
                              </label>
                              <div className={isDisplayTitle ? 'props-input-linked-wrap' : undefined}>
                                <input
                                  id={`pf-${fieldDef.path}`}
                                  key={`${nodeId}-${fieldDef.path}-${String(isLinked)}-${isLinked ? displayValue : ''}`}
                                  type="text"
                                  className={`props-input${fieldDef.kind === 'url' ? ' props-input-url' : ''}${isLinked ? ' props-input-linked' : ''}`}
                                  defaultValue={displayValue}
                                  disabled={busy || isLinked}
                                  placeholder={fieldDef.placeholder ?? (fieldDef.kind === 'url' ? 'https://… of pad/naar/bestand' : '')}
                                  onBlur={(e) => handlePropFieldChange(fieldDef.path, e.currentTarget.value)}
                                />
                                {isDisplayTitle ? (
                                  <button
                                    type="button"
                                    className={`props-link-toggle${isLinked ? ' props-link-toggle--linked' : ' props-link-toggle--unlinked'}`}
                                    title={isLinked ? 'Ontkoppelen van Titel' : 'Koppelen aan Titel'}
                                    onClick={() => {
                                      if (!selectedNode) return;
                                      const id = selectedNode.id;
                                      setUnlinkedDisplayTitleIds((prev) => {
                                        const next = new Set(prev);
                                        if (isLinked) {
                                          // Unlink: keep current title value in displayTitle
                                          next.add(id);
                                          handlePropFieldChange('displayTitle', titleValue);
                                        } else {
                                          // Re-link: clear displayTitle back to title value
                                          next.delete(id);
                                          handlePropFieldChange('displayTitle', titleValue);
                                        }
                                        return next;
                                      });
                                    }}
                                  >
                                    {isLinked
                                      ? /* linked: chain icon */
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
                                      : /* unlinked: broken chain icon */
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
                                    }
                                  </button>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}

                        {/* TinyMCE — shown below fields when a richtext field is active */}
                        {selectedFieldPath && activeTab.fields.some((f) => f.kind === 'richtext' && f.path === selectedFieldPath) ? (
                          <div className="props-tinymce-wrap">
                            <p className="props-tinymce-label muted">
                              Editor: {activeTab.fields.find((f) => f.path === selectedFieldPath)?.label ?? selectedFieldPath}
                            </p>
                            <TinyMceEditor
                              apiKey={tinyMceApiKey}
                              value={tinyValue}
                              onEditorChange={handleTinyEditorChange}
                              tinymceScriptSrc={`https://cdn.tiny.cloud/1/${tinyMceApiKey}/tinymce/7/tinymce.min.js`}
                              disabled={busy || !selectedFieldPath || !pkg}
                              init={{
                                height: 280,
                                menubar: false,
                                plugins: 'lists link table code',
                                toolbar:
                                  'undo redo | blocks | bold italic underline | bullist numlist | link | table | removeformat | code',
                                branding: false,
                                statusbar: false,
                              }}
                            />
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : selectedRecord ? (
                  <p className="muted">Geen bewerkbare velden gevonden.</p>
                ) : (
                  <p className="muted">Selecteer een item om eigenschappen te bewerken.</p>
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
                Open eigenschappenpaneel
              </button>
            </section>
          )}
        </section>
      </main>
    </>
  );
}

export default EditorMode;
