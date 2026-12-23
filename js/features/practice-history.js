/* Persistent attempted-question history across Practice and submitted exams. Skipped questions are intentionally excluded. */
(function () {
  'use strict';
  const ready = () => {
    const app = window.app;
    if (!app || typeof app.submitExam !== 'function') return;
    const accountKey = () => typeof app.getLocalIdentityKey === 'function'
      ? app.getLocalIdentityKey()
      : String(app.authUser && app.authUser.uid || 'guest-pending');
    const storageKey = () => 'med_practice_attempt_history_v1_' + accountKey();
    const safeRead = () => {
      try {
        const value = JSON.parse(localStorage.getItem(storageKey()) || '{}');
        return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
      } catch (_) { return {}; }
    };
    const safeWrite = value => {
      try { localStorage.setItem(storageKey(), JSON.stringify(value)); }
      catch (error) { console.warn('[Practice history] Could not save local history:', error); }
    };
    let practiceSyncPromise = null;
    let lastPracticeSyncAt = 0;
    const syncPracticeHistory = () => {
      const league = window.MedGlobalLeague;
      if (!app.authUser || app.authUser.isAnonymous === true ||
          !league || typeof league.syncPracticeHistory !== 'function') return Promise.resolve(false);
      if (practiceSyncPromise) return practiceSyncPromise;
      if (Date.now() - lastPracticeSyncAt < 30000) return Promise.resolve(false);
      const entries = Object.entries(safeRead()).filter(([, entry]) => entry && entry.attempted).map(([key, entry]) => ({
        key,
        questionId: entry.question && entry.question.id != null ? String(entry.question.id) : null,
        subject: entry.subject || (entry.question && entry.question.subject) || 'Medical',
        attempts: Math.max(0, Number(entry.attempts) || 0),
        wrongAttempts: Math.max(0, Number(entry.wrongAttempts) || 0),
        updatedAt: Number(entry.updatedAt) || Date.now()
      }));
      if (!entries.length) return Promise.resolve(false);
      lastPracticeSyncAt = Date.now();
      practiceSyncPromise = league.syncPracticeHistory(entries).then(() => true).catch(error => {
        console.warn('[Practice history] Server sync failed; local history is retained.', error);
        return false;
      }).finally(() => { practiceSyncPromise = null; });
      return practiceSyncPromise;
    };
    // Reconcile the counter with the recent saved exam snapshots as well. This
    // backfills model/random exams completed before this tracker counted all modes.
    const syncSavedExamHistory = () => {
      let saved = [];
      try {
        const value = JSON.parse(localStorage.getItem(app.getHistoryKey()) || '[]');
        if (Array.isArray(value)) saved = value;
      } catch (_) {}
      if (!saved.length) return;
      const summary = new Map();
      saved.forEach((attempt, savedIndex) => {
        const questions = Array.isArray(attempt?.reviewData?.questions) ? attempt.reviewData.questions : [];
        const answers = Array.isArray(attempt?.reviewData?.userAnswers) ? attempt.reviewData.userAnswers : [];
        const attemptId = String(attempt?.attemptId || attempt?.startedAt || attempt?.date || ('legacy-' + savedIndex));
        questions.forEach((question, index) => {
          const answer = answers[index];
          if (answer === null || answer === undefined || answer === '') return;
          const key = questionKey(question);
          if (!key) return;
          const correctIndex = answerIndexForQuestion(question);
          const row = summary.get(key) || {
            question, subject: question?.subject || 'Medical', attempts: 0,
            wrongAttempts: 0, latestAttemptId: '', attemptIds: new Set()
          };
          // Local and server snapshots can contain the same exam. Count each
          // attempt once, but retain distinct repeats of the same question.
          if (!row.attemptIds.has(attemptId)) {
            row.attemptIds.add(attemptId);
            row.attempts++;
            if (correctIndex >= 0 && Number(answer) !== correctIndex) row.wrongAttempts++;
          }
          if (!row.latestAttemptId) {
            row.latestAttemptId = attemptId;
            row.latestAnswer = Number(answer);
            row.latestCorrectIndex = correctIndex;
            row.latestWrong = correctIndex >= 0 && Number(answer) !== correctIndex;
            row.updatedAt = Date.parse(attempt?.date || '') || Number(attempt?.startedAt) || Date.now();
          }
          summary.set(key, row);
        });
      });
      if (!summary.size) return;
      const history = safeRead();
      let changed = false;
      summary.forEach((row, key) => {
        const previous = history[key] || {};
        const records = Array.isArray(previous.attemptRecords) ? previous.attemptRecords : [];
        const knownWrong = records.filter(record => record && record.correct === false).length;
        const previousWrong = Number.isFinite(Number(previous.wrongAttempts))
          ? Math.max(0, Number(previous.wrongAttempts))
          : (records.length ? knownWrong : (previous.correct === false ? 1 : 0));
        const attempts = Math.max(0, Number(previous.attempts) || 0, records.length, row.attempts);
        const wrongAttempts = Math.max(previousWrong, row.wrongAttempts);
        if (attempts !== Number(previous.attempts || 0) || wrongAttempts !== previousWrong) changed = true;
        history[key] = {
          ...previous, key, question: previous.question || row.question,
          subject: previous.subject || row.subject, attempts, wrongAttempts,
          attempted: true
        };
      });
      if (changed) safeWrite(history);
    };
    const questionKey = q => String(q && q.id != null ? q.id : [
      q && q.subject || '', q && q.year || '', q && (q.question || q.questionText || q.question_bn || q.question_en) || ''
    ].join('|')).toLowerCase().replace(/\s+/g, ' ').trim();
    // Normalize both answer: 3 and correctAnswer: "D" source formats.
    const answerIndexForQuestion = q => {
      const raw = q && (q.answer ?? q.correctAnswer ?? q.correct_answer ?? q.correctOption);
      if (Number.isInteger(raw)) return raw >= 0 && raw <= 3 ? raw : -1;
      const value = String(raw == null ? '' : raw).trim().toUpperCase();
      if (/^[0-3]$/.test(value)) return Number(value);
      const letterIndex = 'ABCD'.indexOf(value);
      if (letterIndex >= 0) return letterIndex;
      const options = q && q.options;
      if (Array.isArray(options)) return options.findIndex(option => String(option).trim() === String(raw).trim());
      if (options && typeof options === 'object') {
        return ['A','B','C','D'].findIndex(letter => String(options[letter] ?? '').trim() === String(raw).trim());
      }
      return -1;
    };
    const cumulativeWrongAttempts = entry => {
      const records = Array.isArray(entry && entry.attemptRecords) ? entry.attemptRecords : [];
      const recorded = records.filter(record => record && record.correct === false).length;
      return Math.max(entry && entry.wrong ? 1 : 0, Number(entry && entry.wrongAttempts) || 0, recorded);
    };
    const esc = value => String(value == null ? '' : value).replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
    const questionText = q => q && (q.question_bn || q.question || q.questionText || q.question_en) || 'Question text unavailable';
    const answerText = (q, index) => q && Array.isArray(q.options) && q.options[index] != null ? q.options[index] : String(index == null ? '—' : index);
    const explanationText = q => q && (q.explanation_bn || q.explanationBn || q.explanation || q.explanation_en || q.solution || q.answerExplanation || q.rationale) || '';
    let filter='wrong';
    function renderHistory(){
      const view=document.getElementById('view-practice');if(!view)return;let panel=document.getElementById('practice-attempt-history');
      if(!panel){panel=document.createElement('section');panel.id='practice-attempt-history';panel.className='practice-attempt-history';const host=document.getElementById('enhanced-review-history')||document.getElementById('practice-browser')||view;host.insertAdjacentElement('afterend',panel);}
      syncSavedExamHistory();
      syncPracticeHistory();
      const attempts=safeRead(),rk='med_review_history_v2_'+accountKey();let reviews={};try{reviews=JSON.parse(localStorage.getItem(rk)||'{}')||{};}catch(_){}
      const map=new Map();Object.values(attempts).filter(e=>e&&e.attempted).forEach(e=>{const r=reviews[e.key]||{};map.set(e.key,{...e,reviewed:!!r.reviewed,wrong:cumulativeWrongAttempts(e)>0||!!(r.wrong===undefined?!e.correct:r.wrong)});});
      Object.values(reviews).filter(e=>e&&(e.reviewed||e.wrong)).forEach(e=>{const p=map.get(e.key)||{};map.set(e.key,{...e,...p,key:e.key,question:p.question||e.question,reviewed:!!e.reviewed,wrong:cumulativeWrongAttempts(p)>0||!!e.wrong});});
      const entries=[...map.values()],wrong=entries.filter(e=>e.wrong),reviewed=entries.filter(e=>e.reviewed),attemptTotal=entries.reduce((sum,e)=>sum+Math.max(1,Number(e.attempts)||1),0),shown=filter==='wrong'?wrong:filter==='reviewed'?reviewed:entries;
      panel.innerHTML='<h3>Practice History <span class="practice-history-total">('+entries.length+' saved questions)</span></h3><p class="text-sm opacity-75">প্রশ্ন, উত্তর ও ব্যাখ্যা review করার জন্য এখানে সংরক্ষিত থাকে।</p><div class="practice-history-toolbar" role="group" aria-label="Practice history filters"><button type="button" data-practice-history-filter="attempts" class="'+(filter==='attempts'?'active':'')+'">Attempts ('+attemptTotal+')</button><button type="button" data-practice-history-filter="wrong" class="'+(filter==='wrong'?'active':'')+'">Wrong Attempts ('+wrong.length+')</button><button type="button" data-practice-history-filter="reviewed" class="'+(filter==='reviewed'?'active':'')+'">Reviewed ('+reviewed.length+')</button><button type="button" id="practice-history-clear" '+(entries.length?'':'disabled')+'>Clear History</button></div><div class="practice-history-list">'+(shown.length?shown.sort((a,b)=>Number(b.updatedAt||0)-Number(a.updatedAt||0)).map(e=>{const q=e.question||{},ui=e.userAnswerIndex,ci=e.correctAnswerIndex!=null?e.correctAnswerIndex:answerIndexForQuestion(q),has=ui!==null&&ui!==undefined&&ui!=='',wrongAttemptCount=cumulativeWrongAttempts(e);return '<article class="practice-history-card"><div class="practice-history-meta"><span>'+esc(e.subject||q.subject||'Medical')+' · '+(e.wrong?'Wrong':e.reviewed?'Reviewed':'Attempted')+' · '+Math.max(1,Number(e.attempts)||1)+' total attempts · '+wrongAttemptCount+' wrong</span></div><h4>'+esc(questionText(q))+'</h4>'+(Array.isArray(q.options)&&q.options.length?'<div class="practice-history-options"><strong>Options:</strong><ol>'+q.options.map((o,i)=>'<li class="'+(i===Number(ci)?'is-correct-option ':'')+(has&&i===Number(ui)?'is-selected-option':'')+'"><span class="practice-history-option-letter">'+String.fromCharCode(65+i)+'.</span> '+esc(o)+(has&&i===Number(ui)?' <span class="practice-history-option-tag">Your answer</span>':'')+(i===Number(ci)?' <span class="practice-history-option-tag">Correct answer</span>':'')+'</li>').join('')+'</ol></div>':'')+'<div class="practice-history-answer '+(e.wrong?'is-wrong':'is-correct')+'"><strong>Your answer:</strong> '+esc(has?answerText(q,ui):'আগের উত্তর সংরক্ষিত নেই')+'<br><strong>Correct answer:</strong> '+esc(answerText(q,ci))+'</div><section class="practice-history-explanation"><h5>ব্যাখ্যা (Explanation)</h5><p>'+esc(explanationText(q)||'এই প্রশ্নের ডেটায় এখনো ব্যাখ্যা যোগ করা হয়নি।')+'</p></section></article>';}).join(''):'<div class="enhanced-empty">'+(filter==='wrong'?'এখনো কোনো ভুল উত্তর নেই।':filter==='reviewed'?'এখনো কোনো reviewed প্রশ্ন নেই।':'এখনো কোনো attempt সংরক্ষিত নেই।')+'</div>')+'</div>';
      panel.querySelectorAll('[data-practice-history-filter]').forEach(btn=>btn.addEventListener('click',()=>{filter=btn.dataset.practiceHistoryFilter;renderHistory();}));
      panel.querySelector('#practice-history-clear').addEventListener('click',()=>{if(!entries.length||!window.confirm('এই account-এর Practice History মুছে ফেলবেন?'))return;safeWrite({});try{localStorage.removeItem(rk);}catch(_){}renderHistory();});
    }
    const originalSubmit = app.submitExam.bind(app);
    app.submitExam = function (autoSubmitted) {
      const state = this.examState;
      // Ignore duplicate submit events after the original handler has locked this attempt.
      if (state && state.submitted) return originalSubmit(autoSubmitted);
      // Count every submitted exam mode, not only Practice mode. Students also
      // repeat the same question in model/random exams and expect one cumulative
      // wrong-attempt total in Practice History.
      if (state && Array.isArray(state.questions) && Array.isArray(state.userAnswers)) {
        const history = safeRead();
        const now = Date.now();
        state.questions.forEach((question, index) => {
          const answerIndex = state.userAnswers[index];
          if (answerIndex === null || answerIndex === undefined || answerIndex === '') return;
          const key = questionKey(question);
          if (!key) return;
          const previous = history[key];
          const correctIndex = answerIndexForQuestion(question);
          const correct = correctIndex >= 0 && Number(answerIndex) === correctIndex;
          const priorRecords = Array.isArray(previous && previous.attemptRecords) ? previous.attemptRecords : [];
          const knownWrongAttempts = priorRecords.filter(record => record && record.correct === false).length;
          const previousWrongAttempts = Number.isFinite(Number(previous && previous.wrongAttempts))
            ? Math.max(0, Number(previous.wrongAttempts), knownWrongAttempts)
            : (priorRecords.length ? knownWrongAttempts : (previous && previous.correct === false ? 1 : 0));
          const attemptTimestamps = Array.isArray(previous && previous.attemptTimestamps)
            ? previous.attemptTimestamps.slice()
            : [previous && previous.firstAttemptAt, previous && previous.updatedAt]
                .filter((timestamp, i, values) => Number.isFinite(Number(timestamp)) && values.indexOf(timestamp) === i)
                .map(Number);
          attemptTimestamps.push(now);
          const attemptRecords = Array.isArray(previous && previous.attemptRecords) ? previous.attemptRecords.slice() : [];
          const profile = app.profile || {};
          const attemptId = String(state.startedAt || ('attempt-' + now));
          const leaderboardStatusBefore = {
            rank: profile.rank ?? profile.currentRank ?? null,
            rp: profile.rankPoints ?? profile.currentRP ?? null,
            status: profile.leaderboardStatus ?? null
          };
          attemptRecords.push({
            attemptId, timestamp: now, correct: correctIndex >= 0 ? correct : null, subject: question && question.subject || 'Medical',
            source: question && (question.source || question.year) || '',
            leaderboardStatusBefore
          });
          history[key] = {
            key, question, subject: question && question.subject || 'Medical',
            userAnswerIndex: Number(answerIndex), correctAnswerIndex: correctIndex,
            correct: correctIndex >= 0 ? correct : null, attempted: true,
            attempts: Math.max(0, Number(previous && previous.attempts) || 0, priorRecords.length) + 1,
            wrongAttempts: previousWrongAttempts + (correctIndex >= 0 && !correct ? 1 : 0),
            lastAttemptMode: String(state.mode || 'exam'),
            attemptTimestamps, attemptRecords, leaderboardStatusBefore,
            firstAttemptAt: previous && previous.firstAttemptAt || now, updatedAt: now
          };
        });
        safeWrite(history);
        syncPracticeHistory();
        const rk='med_review_history_v2_'+accountKey();let rh={};try{rh=JSON.parse(localStorage.getItem(rk)||'{}')||{};}catch(_){}
        state.questions.forEach((q,i)=>{const ans=state.userAnswers[i];if(ans===null||ans===undefined||ans==='')return;const key=questionKey(q),ci=answerIndexForQuestion(q),p=rh[key]||{key,question:q,reviewed:false,wrong:false};rh[key]={...p,key,question:q,userAnswerIndex:Number(ans),correctAnswerIndex:ci>=0?ci:null,wrong:ci>=0&&Number(ans)!==ci,updatedAt:now};});
        try{localStorage.setItem(rk,JSON.stringify(rh));}catch(_){}renderHistory();
      }
      return originalSubmit(autoSubmitted);
    };
    const originalShowView = app.showView.bind(app);
    app.showView = function (name, ...args) {
      const result = originalShowView(name, ...args);
      if (name === 'practice') renderHistory();
      return result;
    };
    const originalAuth = app.setAuthState && app.setAuthState.bind(app);
    if (originalAuth) app.setAuthState = function (user, ...args) {
      const result = originalAuth(user, ...args);
      renderHistory();
      return result;
    };
    renderHistory();
    syncPracticeHistory();
  };
  if (document.readyState === 'complete') ready();
  else window.addEventListener('load', ready, { once: true });
})();
