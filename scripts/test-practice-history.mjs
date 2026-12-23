import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../js/features/practice-history.js', import.meta.url), 'utf8');
let activeElements;

class MockElement {
  constructor(id = '') {
    this.id = id;
    this.dataset = {};
    this.className = '';
    this.innerHTML = '';
    this.filterButtons = [];
    this.classList = { add() {}, remove() {}, toggle() {}, contains() { return false; } };
  }
  insertAdjacentElement(_position, element) { activeElements.set(element.id, element); }
  querySelectorAll(selector) {
    if (selector !== '[data-practice-history-filter]') return [];
    this.filterButtons = ['attempts', 'wrong', 'reviewed'].map(value => {
      const button = { dataset: { practiceHistoryFilter: value }, addEventListener(_event, handler) { this.onClick = handler; } };
      return button;
    });
    return this.filterButtons;
  }
  querySelector(selector) {
    return selector === '#practice-history-clear' ? { addEventListener() {} } : null;
  }
}

function createHarness(savedHistory = []) {
  const elements = new Map();
  activeElements = elements;
  elements.set('view-practice', new MockElement('view-practice'));
  const document = {
    readyState: 'complete',
    getElementById: id => elements.get(id) || null,
    createElement: () => new MockElement()
  };
  const storage = new Map();
  if (savedHistory.length) storage.set('exam_history', JSON.stringify(savedHistory));
  const localStorage = {
    getItem: key => storage.has(key) ? storage.get(key) : null,
    setItem: (key, value) => storage.set(key, String(value)),
    removeItem: key => storage.delete(key)
  };
  const app = {
    profile: {},
    examState: null,
    getHistoryKey: () => 'exam_history',
    getLocalIdentityKey: () => 'practice-history-test-user',
    submitExam() {
      if (this.examState?.submitted) return;
      this.examState.submitted = true;
      return 'submitted';
    },
    showView() { return true; }
  };
  const window = { app, addEventListener() {} };
  runInNewContext(source, { window, document, localStorage, console: { warn() {}, error() {} } });
  return { app, storage, elements };
}

const question = {
  id: 'practice-history-regression-question',
  subject: 'biology',
  correctAnswer: 'D',
  options: ['Option A', 'Option B', 'Option C', 'Option D'],
  explanation: 'Regression-test explanation'
};

// Repeated wrong submissions count individually; a duplicate submit event for
// the same locked exam must not count twice. A later correct answer must not
// erase the earlier wrong-attempt total or remove the question from Wrong.
{
  const { app, storage, elements } = createHarness();
  for (let attempt = 1; attempt <= 3; attempt++) {
    app.examState = {
      questions: [question], userAnswers: [0], mode: 'practice',
      startedAt: 1000 + attempt, submitted: false
    };
    app.submitExam(false);
    app.submitExam(false);
  }
  app.examState = {
    questions: [question], userAnswers: [3], mode: 'practice',
    startedAt: 2000, submitted: false
  };
  app.submitExam(false);

  const history = JSON.parse(storage.get('med_practice_attempt_history_v1_practice-history-test-user'));
  const row = history[question.id];
  assert.equal(row.attempts, 4, 'All four distinct answered attempts must be counted.');
  assert.equal(row.wrongAttempts, 3, 'Three wrong attempts must remain after a later correct answer.');
  assert.match(elements.get('practice-attempt-history').innerHTML, /3 wrong attempts/,
    'Wrong filter must continue showing a question with previous wrong attempts.');
  const panel = elements.get('practice-attempt-history');
  assert.match(panel.innerHTML, /Attempts \(4\)/, 'Attempts tab must show the total number of recorded answers.');
  assert.match(panel.innerHTML, /Wrong Attempts \(1\)/, 'Wrong Attempts tab must count questions with at least one wrong answer.');
  panel.filterButtons.find(button => button.dataset.practiceHistoryFilter === 'attempts').onClick();
  assert.match(panel.innerHTML, /4 total attempts · 3 wrong/, 'Attempts tab must display every attempted question and its cumulative attempt counts.');
}

// Backfill saved local/server exam snapshots, accept correctAnswer letter keys,
// and deduplicate the same exam snapshot returned from more than one history source.
{
  const saved = [
    { attemptId: 'exam-1', date: '2026-12-01T00:00:00Z', reviewData: { questions: [question], userAnswers: [0] } },
    { attemptId: 'exam-2', date: '2026-12-02T00:00:00Z', reviewData: { questions: [question], userAnswers: [1] } },
    { attemptId: 'exam-2', date: '2026-12-02T00:00:00Z', reviewData: { questions: [question], userAnswers: [1] } },
    { attemptId: 'exam-3', date: '2026-12-03T00:00:00Z', reviewData: { questions: [question], userAnswers: [3] } },
    { attemptId: 'exam-4', date: '2026-12-04T00:00:00Z', reviewData: { questions: [question], userAnswers: [2] } }
  ];
  const { storage } = createHarness(saved);
  const history = JSON.parse(storage.get('med_practice_attempt_history_v1_practice-history-test-user'));
  const row = history[question.id];
  assert.equal(row.attempts, 4, 'Duplicate copies of one exam must not inflate the attempt total.');
  assert.equal(row.wrongAttempts, 3, 'Backfill must count wrong answers when correctAnswer is a letter.');
}

// Unknown answer keys must not be misreported as a wrong answer.
{
  const unknown = { id: 'unknown-answer-key', subject: 'biology', question: 'No answer key', options: ['A', 'B', 'C', 'D'] };
  const { app, storage } = createHarness();
  app.examState = { questions: [unknown], userAnswers: [0], mode: 'practice', startedAt: 3000, submitted: false };
  app.submitExam(false);
  const history = JSON.parse(storage.get('med_practice_attempt_history_v1_practice-history-test-user'));
  assert.equal(history[unknown.id].attempts, 1);
  assert.equal(history[unknown.id].wrongAttempts, 0);
}

console.log('Practice history regression tests passed: cumulative wrong attempts, duplicate-submit guard, saved-history backfill, and answer-key normalization.');
