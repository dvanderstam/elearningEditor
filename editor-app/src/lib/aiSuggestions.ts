import type { AdaptCollectionKey, JsonObject } from './adaptPackage';
import { getValueByPath } from './pathUtils';

export interface AiSuggestion {
  id: string;
  collection: AdaptCollectionKey;
  index: number;
  path: string;
  oldValue: string;
  newValue: string;
  rationale: string;
}

interface GenerateParams {
  prompt: string;
  collection: AdaptCollectionKey;
  index: number;
  editableFields: string[];
  record: JsonObject;
}

function getStringAtPath(source: JsonObject, path: string): string {
  const value = getValueByPath(source, path);
  return typeof value === 'string' ? value : '';
}

function dedupeSuggestions(suggestions: AiSuggestion[]): AiSuggestion[] {
  const seen = new Set<string>();
  return suggestions.filter((suggestion) => {
    const key = `${suggestion.collection}:${suggestion.index}:${suggestion.path}:${suggestion.newValue}`;
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

function extractQuotedParts(prompt: string): string[] {
  const parts: string[] = [];
  const regex = /"([^"]+)"|'([^']+)'/g;
  let match: RegExpExecArray | null;

  while (true) {
    match = regex.exec(prompt);
    if (!match) {
      break;
    }

    const value = match[1] ?? match[2];
    if (value) {
      parts.push(value.trim());
    }
  }

  return parts;
}

function replaceAllCaseSensitive(source: string, target: string, replacement: string): string {
  return source.split(target).join(replacement);
}

function addSuggestion(
  suggestions: AiSuggestion[],
  params: GenerateParams,
  path: string,
  oldValue: string,
  newValue: string,
  rationale: string,
): void {
  if (oldValue === newValue) {
    return;
  }

  suggestions.push({
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    collection: params.collection,
    index: params.index,
    path,
    oldValue,
    newValue,
    rationale,
  });
}

export function generateAiSuggestions(params: GenerateParams): AiSuggestion[] {
  const prompt = params.prompt.trim();
  if (prompt.length < 4) {
    return [];
  }

  const suggestions: AiSuggestion[] = [];
  const lower = prompt.toLowerCase();
  const quoted = extractQuotedParts(prompt);
  const titleField = params.editableFields.find((field) => /displaytitle|title|subtitle/i.test(field));
  const bodyField = params.editableFields.find(
    (field) => /body|instruction|text|question|feedback|description|caption|label/i.test(field),
  );

  if (lower.includes('vervang') && lower.includes('door') && quoted.length >= 2) {
    const oldNeedle = quoted[0];
    const replacement = quoted[1];

    params.editableFields.forEach((field) => {
      const current = getStringAtPath(params.record, field);
      if (!current.includes(oldNeedle)) {
        return;
      }

      addSuggestion(
        suggestions,
        params,
        field,
        current,
        replaceAllCaseSensitive(current, oldNeedle, replacement),
        `Vervang "${oldNeedle}" door "${replacement}"`,
      );
    });
  }

  const setTitleMatch = prompt.match(/titel\s+(?:op|naar|=)\s+["']?([^"']+)["']?/i);
  if (titleField && setTitleMatch?.[1]) {
    const nextTitle = setTitleMatch[1].trim();
    addSuggestion(
      suggestions,
      params,
      titleField,
      getStringAtPath(params.record, titleField),
      nextTitle,
      'Pas titel aan op basis van prompt',
    );
  }

  const setTextMatch = prompt.match(
    /(?:tekst|body|uitleg|intro)\s+(?:op|naar|=)\s+["']?([^"']+)["']?/i,
  );
  if (bodyField && setTextMatch?.[1]) {
    const nextBody = setTextMatch[1].trim();
    addSuggestion(
      suggestions,
      params,
      bodyField,
      getStringAtPath(params.record, bodyField),
      nextBody,
      'Pas hoofdtekst aan op basis van prompt',
    );
  }

  if (bodyField && lower.includes('voeg') && lower.includes('toe') && quoted.length >= 1) {
    const current = getStringAtPath(params.record, bodyField);
    const addition = quoted[0];
    const separator = current.endsWith(' ') || current.length === 0 ? '' : ' ';
    addSuggestion(
      suggestions,
      params,
      bodyField,
      current,
      `${current}${separator}${addition}`,
      'Voeg extra tekst toe aan hoofdtekst',
    );
  }

  if (suggestions.length === 0 && quoted.length === 1 && bodyField) {
    addSuggestion(
      suggestions,
      params,
      bodyField,
      getStringAtPath(params.record, bodyField),
      quoted[0],
      'Fallback: gebruik opgegeven tekst voor hoofdtekst',
    );
  }

  return dedupeSuggestions(suggestions);
}
