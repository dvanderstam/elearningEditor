/**
 * Smoke tests — kritieke pure functies
 *
 * Getest:
 *   pathUtils  : splitPath, getValueByPath, setValueByPath
 *   adaptPackage: writeFieldAtPath
 *   DOM helpers: replaceTextNodes-logica
 *
 * Run:  npm test
 */

import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';

// ---------------------------------------------------------------------------
// DOM polyfill (happy-dom) voor de DOM-tests
// ---------------------------------------------------------------------------
before(() => {
  const win = new Window();
  // @ts-expect-error — globale DOM instellen voor node:test omgeving
  global.document = win.document;
  // @ts-expect-error
  global.NodeFilter = win.NodeFilter;
});

// Compatibility shim: vitest-stijl expect() → node:assert
function expect(actual: unknown) {
  return {
    toBe: (expected: unknown) => assert.strictEqual(actual, expected),
    toEqual: (expected: unknown) => assert.deepStrictEqual(actual, expected),
    toBeUndefined: () => assert.strictEqual(actual, undefined),
  };
}
import { splitPath, getValueByPath, setValueByPath } from './pathUtils';
import { writeFieldAtPath } from './adaptPackage';
import type { JsonObject } from './adaptPackage';

// ---------------------------------------------------------------------------
// splitPath
// ---------------------------------------------------------------------------
describe('splitPath', () => {
  it('splitst een eenvoudig pad', () => {
    expect(splitPath('title')).toEqual(['title']);
  });

  it('splitst een genest pad', () => {
    expect(splitPath('_pageLevelProgress._isEnabled')).toEqual([
      '_pageLevelProgress',
      '_isEnabled',
    ]);
  });

  it('herkent array-indices', () => {
    expect(splitPath('_items[0].text')).toEqual(['_items', 0, 'text']);
  });

  it('retourneert lege array voor leeg pad', () => {
    expect(splitPath('')).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// getValueByPath
// ---------------------------------------------------------------------------
describe('getValueByPath', () => {
  const record: JsonObject = {
    title: 'Hallo',
    _pageLevelProgress: { _isEnabled: true },
    _items: [{ text: 'Eerste' }, { text: 'Tweede' }],
  };

  it('leest een top-level veld', () => {
    expect(getValueByPath(record, 'title')).toBe('Hallo');
  });

  it('leest een genest veld', () => {
    expect(getValueByPath(record, '_pageLevelProgress._isEnabled')).toBe(true);
  });

  it('leest een array-item', () => {
    expect(getValueByPath(record, '_items[1].text')).toBe('Tweede');
  });

  it('retourneert undefined voor onbestaand pad', () => {
    expect(getValueByPath(record, 'bestaat.niet')).toBeUndefined();
  });

  it('retourneert undefined bij out-of-bounds index', () => {
    expect(getValueByPath(record, '_items[99].text')).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// setValueByPath
// ---------------------------------------------------------------------------
describe('setValueByPath', () => {
  it('schrijft een top-level veld', () => {
    const rec: JsonObject = { title: 'Oud' };
    setValueByPath(rec, 'title', 'Nieuw');
    expect(rec.title).toBe('Nieuw');
  });

  it('schrijft een genest veld', () => {
    const rec: JsonObject = { _pageLevelProgress: { _isEnabled: false } };
    setValueByPath(rec, '_pageLevelProgress._isEnabled', true);
    expect((rec._pageLevelProgress as JsonObject)._isEnabled).toBe(true);
  });

  it('schrijft in een array-item', () => {
    const rec: JsonObject = { _items: [{ text: 'Oud' }] };
    setValueByPath(rec, '_items[0].text', 'Nieuw');
    expect((rec._items as JsonObject[])[0].text).toBe('Nieuw');
  });

  it('retourneert false voor leeg pad', () => {
    expect(setValueByPath({}, '', 'x')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// writeFieldAtPath
// ---------------------------------------------------------------------------
describe('writeFieldAtPath', () => {
  it('schrijft een string-veld', () => {
    const rec: JsonObject = { displayTitle: '' };
    expect(writeFieldAtPath(rec, 'displayTitle', 'Nieuwe titel')).toBe(true);
    expect(rec.displayTitle).toBe('Nieuwe titel');
  });

  it('schrijft een boolean-veld', () => {
    const rec: JsonObject = { _isOptional: false };
    writeFieldAtPath(rec, '_isOptional', true);
    expect(rec._isOptional).toBe(true);
  });

  it('schrijft een number-veld', () => {
    const rec: JsonObject = { _requireCompletionOf: -1 };
    writeFieldAtPath(rec, '_requireCompletionOf', 3);
    expect(rec._requireCompletionOf).toBe(3);
  });

  it('schrijft in een genest object', () => {
    const rec: JsonObject = { _pageLevelProgress: { _isEnabled: false } };
    writeFieldAtPath(rec, '_pageLevelProgress._isEnabled', true);
    expect((rec._pageLevelProgress as JsonObject)._isEnabled).toBe(true);
  });

  it('maakt tussenliggende objecten aan als ze niet bestaan', () => {
    const rec: JsonObject = {};
    writeFieldAtPath(rec, '_feedback.correct', 'Goed gedaan!');
    expect(((rec._feedback as JsonObject).correct)).toBe('Goed gedaan!');
  });

  it('schrijft in een array-item via bracket-notatie', () => {
    const rec: JsonObject = { _items: [{ text: '' }] };
    writeFieldAtPath(rec, '_items[0].text', 'Optie A');
    expect((rec._items as JsonObject[])[0].text).toBe('Optie A');
  });

  it('retourneert false voor leeg pad', () => {
    expect(writeFieldAtPath({}, '', 'x')).toBe(false);
  });

  it('retourneert false als tussenliggend node geen object is', () => {
    const rec: JsonObject = { title: 'string, geen object' };
    expect(writeFieldAtPath(rec, 'title.nested', 'x')).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// DOM helpers — replaceTextNodes-achtig gedrag
// (inline, want de functie zit in EditorMode.tsx als module-level func;
//  hier testen we de logica zelf zodat we zeker zijn van de textNode-walker)
// ---------------------------------------------------------------------------
describe('replaceTextNodes-logica (inline)', () => {
  function replaceTextNodes(root: Node, oldText: string, newText: string): number {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const matches: Text[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (node.nodeValue?.includes(oldText)) matches.push(node);
    }
    matches.forEach((n) => {
      n.nodeValue = (n.nodeValue ?? '').split(oldText).join(newText);
    });
    return matches.length;
  }

  it('vervangt tekst in een simpele tekstnode', () => {
    const div = document.createElement('div');
    div.textContent = 'Hallo wereld';
    const count = replaceTextNodes(div, 'wereld', 'test');
    expect(count).toBe(1);
    expect(div.textContent).toBe('Hallo test');
  });

  it('vervangt tekst in geneste elementen', () => {
    const div = document.createElement('div');
    div.innerHTML = '<p>Eerste zin</p><p>Tweede zin</p>';
    const count = replaceTextNodes(div, 'zin', 'regel');
    expect(count).toBe(2);
    expect(div.textContent).toBe('Eerste regelTweede regel');
  });

  it('retourneert 0 als de tekst niet gevonden wordt', () => {
    const div = document.createElement('div');
    div.textContent = 'Niets te vervangen';
    expect(replaceTextNodes(div, 'bestaat niet', 'x')).toBe(0);
  });

  it('laat event listeners intact (innerHTML niet vervangen)', () => {
    const div = document.createElement('div');
    const span = document.createElement('span');
    span.textContent = 'Klik mij';
    let clicked = false;
    span.addEventListener('click', () => { clicked = true; });
    div.appendChild(span);
    replaceTextNodes(div, 'Klik mij', 'Klik hier');
    span.click();
    expect(clicked).toBe(true);
    expect(span.textContent).toBe('Klik hier');
  });
});
