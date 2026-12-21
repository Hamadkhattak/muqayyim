// Run with: npm test  (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capitaliseName } from './nameCase.js';

test('lower-case names get a capital at the start of each word', () => {
  assert.equal(capitaliseName('muhammad umar khan'), 'Muhammad Umar Khan');
});

test('extra spaces are trimmed and collapsed', () => {
  assert.equal(capitaliseName('  ayesha    khan  '), 'Ayesha Khan');
  assert.equal(capitaliseName('ayesha\tkhan'), 'Ayesha Khan');
});

test('hyphenated parts each get a capital', () => {
  assert.equal(capitaliseName('fatima al-farsi'), 'Fatima Al-Farsi');
  assert.equal(capitaliseName('mary-jane watson'), 'Mary-Jane Watson');
});

test("apostrophes (' and ’) start a new part", () => {
  assert.equal(capitaliseName("sean o'brien"), "Sean O'Brien");
  assert.equal(capitaliseName('sean o’brien'), 'Sean O’Brien');
  assert.equal(capitaliseName("d'souza"), "D'Souza");
});

test('already-correct names, and the rest of each part, are left as typed', () => {
  assert.equal(capitaliseName('Muhammad Umar Khan'), 'Muhammad Umar Khan');
  assert.equal(capitaliseName('Ewan McKay'), 'Ewan McKay');
  assert.equal(capitaliseName('JOHN SMITH'), 'JOHN SMITH');
  assert.equal(capitaliseName('élodie durand'), 'Élodie Durand');
});

test('empty, missing or blank → empty string', () => {
  assert.equal(capitaliseName(''), '');
  assert.equal(capitaliseName('   '), '');
  assert.equal(capitaliseName(undefined), '');
  assert.equal(capitaliseName(null), '');
});
