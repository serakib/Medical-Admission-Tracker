import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const questions = JSON.parse(fs.readFileSync(path.join(root, 'data/questions.json'), 'utf8'));
const sample = questions.find(q => q && q.options && !Array.isArray(q.options) && q.explanation);

assert.ok(sample, 'Question Bank must include the keyed A/B/C/D option format used by production data.');
const letters = ['A', 'B', 'C', 'D'];
const normalized = letters.map(letter => sample.options[letter] ?? '');
assert.ok(normalized.every(value => String(value).trim()), 'All four keyed options must normalize in A/B/C/D order.');

assert.ok(app.includes("letters.map(letter => q?.options?.[letter] ?? '')"),
  'Option analysis must normalize keyed question options before mapping.');
assert.ok(app.includes("optionLabels.map(letter => q?.options?.[letter] ?? '')"),
  'Answer Review cards must render keyed options instead of silently omitting them.');
assert.ok(app.includes('const rows = hasCompleteOptionAnalysis\n            ? reviewOptions'),
  'Detailed option analysis must iterate over normalized options and not throw on object data.');


assert.ok(app.includes("document.createElement('div')") && app.includes("card.setAttribute('role', 'article')"),
  'Answer Review cards must use the styled visible card element while retaining article semantics.');
assert.ok(app.includes("question?.options && typeof question.options === 'object' ? { ...question.options } : []"),
  'Saved review snapshots must preserve keyed A/B/C/D option objects.');
assert.ok(app.includes("card.style.cssText = 'display:block; visibility:visible; opacity:1; width:100%; min-width:0; color:var(--text-primary, #e5e7eb);';"),
  'Answer Review cards must not inherit a hidden or invisible display state.');

console.log('Answer Review rendering regression checks passed.');
