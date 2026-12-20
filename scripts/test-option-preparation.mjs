import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const questions = JSON.parse(fs.readFileSync(path.join(root, 'data/questions.json'), 'utf8'));
const session = questions.filter(q => q.year === '2026-2027');
assert.equal(session.length, 100);
const counts = Object.fromEntries(['biology','chemistry','physics','english','gk'].map(s => [s,session.filter(q=>q.subject===s).length]));
assert.deepEqual(counts,{biology:38,chemistry:19,physics:14,english:15,gk:14});
for (const q of session) {
 assert.ok(['A','B','C','D'].includes(q.correctAnswer),q.id+': bad answer');
 assert.ok(q.explanation?.trim().length>=30,q.id+': no main explanation');
 assert.ok(q.preparationNote?.trim().length>=40,q.id+': no preparation note');
 for(const letter of ['A','B','C','D']){
  assert.ok(q.options?.[letter],q.id+': missing option '+letter);
  assert.ok(q.optionExplanations?.[letter]?.trim().length>=25,q.id+'/'+letter+': missing explanation');
 }
}
const expected={bio_184:'A',bio_188:'B',bio_191:'A',bio_194:'C',bio_200:'C',chem_149:'A',phy_133:'D',eng_143:'B',gk_079:'C'};
for(const [id,a] of Object.entries(expected))assert.equal(session.find(q=>q.id===id)?.correctAnswer,a,id+': key mismatch');
assert.equal(session.find(q=>q.id==='gk_079')?.options?.C,'দায়িত্ববান');
const app=fs.readFileSync(path.join(root,'js/app.js'),'utf8'),styles=fs.readFileSync(path.join(root,'css/style.css'),'utf8');
assert.ok(app.includes('q.preparationNote'));assert.ok(app.includes('mat-option-analysis__prep'));assert.ok(styles.includes('.mat-option-analysis__prep'));

assert.match(app,/const correctIndex = Number\\.isInteger\\(q\\?\\.answer\\)[\\s\\S]*?filter\\(\\(\\{ index \\}\\) => index !== correctIndex\\)/,
 'Option analysis must omit the correct option because the main explanation already covers it.');
assert.ok(app.includes('ভুল তিনটি Option-এর ব্যাখ্যা'));
assert.ok(app.includes('প্রতিটি ভুল Option কেন ভুল'));

console.log('[option-preparation] 100 questions, 400 option explanations and 100 revision notes validated.');
