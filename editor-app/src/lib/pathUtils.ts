import type { JsonObject, JsonValue } from './adaptPackage';

export type PathStep = string | number;

const stepMatcher = /([^[.\]]+)|\[(\d+)\]/g;

export function splitPath(path: string): PathStep[] {
  const steps: PathStep[] = [];
  let match: RegExpExecArray | null = stepMatcher.exec(path);

  while (match) {
    if (match[1]) {
      steps.push(match[1]);
    } else if (match[2]) {
      steps.push(Number(match[2]));
    }

    match = stepMatcher.exec(path);
  }

  return steps;
}

export function getValueByPath(source: JsonValue, path: string): JsonValue | undefined {
  const steps = splitPath(path);
  let cursor: JsonValue = source;

  for (const step of steps) {
    if (typeof step === 'number') {
      if (!Array.isArray(cursor) || step < 0 || step >= cursor.length) {
        return undefined;
      }

      cursor = cursor[step];
      continue;
    }

    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
      return undefined;
    }

    cursor = (cursor as JsonObject)[step];
  }

  return cursor;
}

export function setValueByPath(source: JsonObject, path: string, value: JsonValue): boolean {
  const steps = splitPath(path);
  if (steps.length === 0) {
    return false;
  }

  let cursor: unknown = source;

  for (let i = 0; i < steps.length - 1; i += 1) {
    const step = steps[i];
    const nextStep = steps[i + 1];

    if (typeof step === 'number') {
      if (!Array.isArray(cursor)) {
        return false;
      }

      const currentValue = cursor[step];
      const mustBeArray = typeof nextStep === 'number';
      const isCompatible = mustBeArray
        ? Array.isArray(currentValue)
        : currentValue && typeof currentValue === 'object' && !Array.isArray(currentValue);

      if (!isCompatible) {
        cursor[step] = mustBeArray ? [] : {};
      }

      cursor = cursor[step];
      continue;
    }

    if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
      return false;
    }

    const cursorObject = cursor as JsonObject;
    const currentValue = cursorObject[step];
    const mustBeArray = typeof nextStep === 'number';
    const isCompatible = mustBeArray
      ? Array.isArray(currentValue)
      : currentValue && typeof currentValue === 'object' && !Array.isArray(currentValue);

    if (!isCompatible) {
      cursorObject[step] = mustBeArray ? [] : {};
    }

    cursor = cursorObject[step];
  }

  const lastStep = steps[steps.length - 1];
  if (typeof lastStep === 'number') {
    if (!Array.isArray(cursor)) {
      return false;
    }

    cursor[lastStep] = value;
    return true;
  }

  if (!cursor || typeof cursor !== 'object' || Array.isArray(cursor)) {
    return false;
  }

  (cursor as JsonObject)[lastStep] = value;
  return true;
}
