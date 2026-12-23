import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const questions = JSON.parse(fs.readFileSync(path.join(root, 'data/questions.json'), 'utf8'));
const duKaQuestions = JSON.parse(fs.readFileSync(path.join(root, 'data/du-ka-questions.json'), 'utf8'));
assert.ok(Array.isArray(duKaQuestions), 'DU Ka dataset must be a separate JSON array.');
const app = fs.readFileSync(path.join(root, 'js/app.js'), 'utf8');
const finalExam = fs.readFileSync(path.join(root, 'js/features/final-exam-type-lifetime.js'), 'utf8');
const styles = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');

const preparationWrapperPaths = [
  'preparation/index.html',
  'preparation/question-bank/index.html',
  'preparation/practice/index.html',
  'preparation/syllabus/index.html',
  'preparation/medical-information/index.html',
  'preparation/admission/medical/index.html',
  'preparation/admission/dhaka-university/a-unit/index.html'
];
for (const relativePath of preparationWrapperPaths) {
  const wrapper = fs.readFileSync(path.join(root, relativePath), 'utf8');
  assert.ok(wrapper.includes("const baseTag = '<base href=\"'"),
    relativePath + ': deep route must inject the deployment-aware base URL.');
  assert.ok(wrapper.includes('document.write(rootedAppHtml)'),
    relativePath + ': deep route must write the app HTML with its corrected base URL.');
  assert.ok(wrapper.includes('appHtml.replace(/<head(\\s[^>]*)?>/i'),
    relativePath + ': the base URL must be injected inside the document head.');
  assert.ok(!wrapper.includes('document.write(appHtml)'),
    relativePath + ': the unbased application document must never be written.');
}

const setupInitialization = app.indexOf('this.setup = {');
assert.ok(setupInitialization >= 0, 'Exam setup must be initialized in the constructor.');
assert.ok(app.indexOf('examCategory: \'both\'', setupInitialization) > setupInitialization,
  'Default exam category must be initialized inside the setup object.');
assert.ok(app.includes("fetchDataset('./data/questions.json', true)"), 'Medical questions must load from the Medical dataset.');
assert.ok(app.includes("fetchDataset('./data/du-ka-questions.json', false)"), 'DU Ka questions must load from their own optional dataset.');
assert.ok(app.includes('this.medicalQuestionBank = medical;') && app.includes('this.duKaQuestionBank = duKa;'), 'Admission datasets must remain separately addressable.');
const categoryMethod = app.slice(app.indexOf('    getQuestionCategory(q) {'), app.indexOf('    populateQuestionBankYearFilter', app.indexOf('    getQuestionCategory(q) {')));
assert.ok(categoryMethod.includes("return 'medical';") && categoryMethod.includes("return 'du-ka';"),
  'Admission category resolution must explicitly recognize Medical and DU metadata.');
assert.ok(!categoryMethod.includes('unit\\\\s*'),
  'A generic Unit A phrase must never classify Medical questions as DU.');
assert.ok(app.includes('q=>q.year===this.previousSelectedYear&&q.isPreviousYear&&(!this.previousCategory||this.getQuestionCategory(q)===this.previousCategory)'),
  'The selected Previous Year category must constrain the displayed paper.');
assert.ok(app.includes('q.year === selectedYear && q.isPreviousYear && (!this.previousCategory || this.getQuestionCategory(q) === this.previousCategory)'),
  'The selected Previous Year category must constrain the quiz question pool.');
assert.ok(finalExam.includes("(!this.previousCategory || this.getQuestionCategory(q)===this.previousCategory)"),
  'The timed Previous Year exam must exclude other admission categories from the selected year.');
assert.ok(app.includes('renderQuestionBankCategoryPicker()'), 'Question Bank must use a category-first picker.');
assert.ok(app.includes('updateQuestionBankFilters()'), 'Question Bank filters must be rebuilt for the selected admission category.');
assert.ok(app.includes('const categoryQuestions=this.getAccessibleQuestionBank().filter'), 'Subject and year filters must use only the selected category and logged-out access set.');
assert.ok(app.includes('subjectFilter.replaceChildren'), 'Subject options must not remain hard-coded to Medical.');
assert.ok(app.includes('yearFilter.replaceChildren'), 'Year options must be limited to the selected category.');
assert.ok(app.includes('if(this.bankCategory && this.bankCategory!==\'all\')'), 'Question Bank must filter by selected admission category.');
assert.ok(!/this\\.setup\\.examCategory\\s*=/.test(app.slice(0, setupInitialization)),
  'Do not access this.setup before the constructor initializes it.');
const metadata = JSON.parse(fs.readFileSync(path.join(root, 'data/question-bank-info.json'), 'utf8'));

assert.equal(questions.length, metadata.totalQuestions, 'Question Bank total must match its metadata.');
assert.ok(questions.length >= 785, 'The complete Question Bank must remain available.');
for (const q of questions) {
  assert.ok(['A','B','C','D'].includes(q.correctAnswer), q.id + ': invalid correct answer');
  assert.ok(q.explanation?.trim().length >= 10 || q.explanation_bn?.trim().length >= 10,
    q.id + ': missing main explanation');
  for (const letter of ['A','B','C','D']) {
    assert.ok(String(q.options?.[letter] || '').trim(), q.id + ': missing option ' + letter);
  }
}


for (const [year, expected] of Object.entries({
  '2016-2017': {biology:31,chemistry:20,physics:23,english:15,gk:11},
  '2017-2018': {biology:28,chemistry:25,physics:18,english:15,gk:14}
})) {
  const paper = questions.filter(q => q.year === year);
  assert.equal(paper.length, 100, year + ': paper must contain 100 questions.');
  const bySubject = Object.fromEntries(['biology','chemistry','physics','english','gk'].map(s =>
    [s, paper.filter(q => q.subject === s).length]));
  assert.deepEqual(bySubject, expected, year + ': subject distribution mismatch.');
  for (const q of paper) {
    assert.ok(q.explanation?.trim().length >= 10, q.id + ': no preserved explanation');
    assert.ok(['A','B','C','D'].includes(q.correctAnswer), q.id + ': invalid answer');
  }
}

const previousSession = questions.filter(q => q.year === '2025-2026');
assert.equal(previousSession.length, 100, 'The 2025-2026 previous-year paper must contain 100 questions.');
const previousCounts = Object.fromEntries(['biology','chemistry','physics','english','gk'].map(s =>
  [s, previousSession.filter(q => q.subject === s).length]
));
assert.deepEqual(previousCounts, {biology:30,chemistry:25,physics:15,english:15,gk:15});
for (const q of previousSession) {
  assert.ok(q.explanation?.trim().length >= 30, q.id + ': no main explanation');
  assert.ok(['A','B','C','D'].includes(q.correctAnswer), q.id + ': invalid 2025-2026 answer');
}

for (const [year, expected] of Object.entries({
  '2018-2019': {biology:31,chemistry:21,physics:21,english:16,gk:11},
  '2019-2020': {biology:30,chemistry:25,physics:19,english:15,gk:11}
})) {
  const paper = questions.filter(q => q.year === year);
  assert.equal(paper.length, 100, year + ': paper must contain 100 questions.');
  const bySubject = Object.fromEntries(['biology','chemistry','physics','english','gk'].map(s =>
    [s, paper.filter(q => q.subject === s).length]));
  assert.deepEqual(bySubject, expected, year + ': subject distribution mismatch.');
  for (const q of paper) {
    assert.ok(q.explanation?.trim().length >= 30, q.id + ': no main explanation');
    assert.ok(['A','B','C','D'].includes(q.correctAnswer), q.id + ': invalid answer');
  }
}

const session = questions.filter(q => q.year === '2026-2027');
assert.equal(session.length, 100);
const counts = Object.fromEntries(['biology','chemistry','physics','english','gk'].map(s =>
  [s, session.filter(q => q.subject === s).length]
));
assert.deepEqual(counts, {biology:38,chemistry:19,physics:14,english:15,gk:14});

for (const q of session) {
  assert.ok(q.explanation?.trim().length >= 30, q.id + ': no main explanation');
  assert.ok(q.preparationNote?.trim().length >= 40, q.id + ': no preparation note');
  for (const letter of ['A','B','C','D']) {
    assert.ok(q.optionExplanations?.[letter]?.trim().length >= 25, q.id + '/' + letter + ': missing explanation');
  }
}

const expected = {
  bio_184:'A', bio_188:'B', bio_191:'A', bio_194:'C', bio_200:'C',
  chem_149:'A', phy_133:'D', eng_143:'B', gk_079:'C'
};
for (const [id, answer] of Object.entries(expected)) {
  assert.equal(session.find(q => q.id === id)?.correctAnswer, answer, id + ': key mismatch');
}
assert.equal(session.find(q => q.id === 'gk_079')?.options?.C, 'দায়িত্ববান');

assert.ok(app.includes('const hasCompleteOptionAnalysis = Boolean(q?.optionExplanations)'),
  'Detailed option analysis must be enabled only when all four stored explanations exist.');
assert.ok(app.includes('ভুল তিনটি Option-এর ব্যাখ্যা'));
assert.ok(app.includes('mat-option-analysis__main'));
assert.ok(!app.includes('প্রতিটি ভুল Option কেন ভুল'),
  'The unwanted helper subtitle must not appear.');
assert.ok(styles.includes('.mat-option-analysis__main'));
assert.ok(styles.includes('.mat-option-analysis__explanation'));

console.log(`[option-preparation] ${questions.length} questions with main explanations validated; both 2025-2026 and 2026-2027 papers contain 100 questions, and the current-session paper retains all 400 detailed option explanations.`);
