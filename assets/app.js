(function () {
  'use strict';
  const data = window.HIGH_NOTE_DATA;
  const core = window.QuizCore;
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value == null ? '' : value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const categories = { vocabulary: 'المفردات', grammar: 'القواعد', reading: 'القراءة والفهم', functions: 'الوظائف اللغوية', writing: 'الكتابة', pronunciation: 'النطق', other: 'مهارات اللغة' };
  const statusNames = { correct: 'إجابة صحيحة', incorrect: 'إجابة غير صحيحة', unanswered: 'دون إجابة' };
  const icons = {
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m5 12 4 4L19 6"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="3"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/><path d="M12 14v3"/></svg>',
    flag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M5 21V4m0 0c6-5 8 5 15 0v10c-7 5-9-5-15 0"/></svg>',
    clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M12 5c-3-2-7-2-10-1v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Zm0 0v15"/></svg>',
    refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M20 7v5h-5M4 17v-5h5"/><path d="M6 7a7 7 0 0 1 12-1l2 6M4 12l2 6a7 7 0 0 0 12-1"/></svg>',
    print: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 8V3h10v5M7 17H4V9h16v8h-3"/><path d="M7 14h10v7H7zM16 11h1"/></svg>'
  };
  let active = null;
  let history = [];
  let currentResult = null;
  let currentView = 'home';
  let filter = 'all';
  let storageWorks = true;
  let toastTimer;
  const keys = { active: 'highnote-active-v1', history: 'highnote-history-v1' };
  const maxHistory = 15;
  let bankErrors = [];

  function readStorage(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch (_) { storageWorks = false; return fallback; }
  }
  function writeStorage(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (_) { storageWorks = false; }
  }
  function bankFor(id) { return data.banks[String(id)]; }
  function versionFor(id) { return bankFor(id).version || data.version; }
  function unitFor(id) { return data.units.find(unit => unit.id === id); }
  function questionList(attempt) {
    const lookup = new Map(bankFor(attempt.unitId).questions.map(q => [q.id, q]));
    return attempt.questionIds.map(id => lookup.get(id));
  }
  function canStart(id) {
    const unit = unitFor(id);
    return Boolean(unit && unit.active && bankFor(id) && !bankErrors.includes(id));
  }
  function safeAttempt(raw, completed) {
    if (!raw || !canStart(raw.unitId)) return null;
    return core.sanitizeAttempt(raw, bankFor(raw.unitId), versionFor(raw.unitId), data.questionsPerAttempt, completed);
  }
  function countAnswers(attempt) { return attempt.questionIds.filter(id => Number.isInteger(attempt.answers[id])).length; }
  function saveActive() {
    if (active) active.updatedAt = Date.now();
    writeStorage(keys.active, active);
  }
  function duration(ms) {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    if (hours) return hours + ':' + String(minutes % 60).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
    return String(minutes).padStart(2, '0') + ':' + String(seconds % 60).padStart(2, '0');
  }
  function dateLabel(timestamp) {
    return new Intl.DateTimeFormat('ar-JO', { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
  }
  function toast(message) {
    clearTimeout(toastTimer);
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('visible');
    el.hidden = false;
    toastTimer = setTimeout(() => { el.classList.remove('visible'); el.hidden = true; }, 4200);
  }
  function confirmDialog(title, text, confirmText = 'متابعة', cancelText = 'تراجع') {
    const dialog = $('#app-dialog');
    $('#dialog-title').textContent = title;
    $('#dialog-text').textContent = text;
    $('#dialog-confirm').textContent = confirmText;
    $('#dialog-cancel').textContent = cancelText || 'إغلاق';
    $('#dialog-cancel').hidden = !cancelText;
    return new Promise(resolve => {
      let settled = false;
      function finish(answer) {
        if (settled) return;
        settled = true;
        dialog.close();
        dialog.removeEventListener('cancel', cancel);
        $('#dialog-confirm').onclick = null;
        $('#dialog-cancel').onclick = null;
        resolve(answer);
      }
      function cancel(event) { event.preventDefault(); finish(false); }
      $('#dialog-confirm').onclick = () => finish(true);
      $('#dialog-cancel').onclick = () => finish(false);
      dialog.addEventListener('cancel', cancel);
      dialog.showModal();
      $('#dialog-confirm').focus();
    });
  }
  function focusHeading(selector) {
    requestAnimationFrame(() => {
      const heading = $(selector);
      if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
    });
  }
  function showView(view, options = {}) {
    if (view === 'quiz' && !active) view = 'home';
    if (view === 'results' && !currentResult) view = 'home';
    currentView = view;
    ['home', 'quiz', 'results', 'history'].forEach(name => { $('#' + name + '-view').hidden = name !== view; });
    document.body.dataset.view = view;
    document.querySelectorAll('[data-action="home"], [data-action="history"]').forEach(el => {
      const selected = (el.dataset.action === 'home' && view === 'home') || (el.dataset.action === 'history' && view === 'history');
      if (selected) el.setAttribute('aria-current', 'page'); else el.removeAttribute('aria-current');
    });
    if (view === 'home') renderHome();
    if (view === 'quiz') renderQuiz();
    if (view === 'results') renderResults();
    if (view === 'history') renderHistory();
    try { window.history.replaceState(null, '', '#' + view); } catch (_) { /* file preview */ }
    if (options.scroll !== false) window.scrollTo({ top: 0, behavior: 'instant' });
    if (options.focus !== false) focusHeading('#' + view + '-view h1, #' + view + '-view h2');
  }
  function renderHome() {
    const activeUnits = data.units.filter(unit => canStart(unit.id));
    const total = activeUnits.reduce((sum, unit) => sum + bankFor(unit.id).questions.length, 0);
    if ($('#bank-count')) $('#bank-count').textContent = total;
    if ($('#available-unit-count')) $('#available-unit-count').textContent = activeUnits.length;
    if ($('#availability-label')) $('#availability-label').textContent = activeUnits.length === 1 ? 'وحدة واحدة متاحة' : activeUnits.length === 2 ? 'وحدتان متاحتان' : activeUnits.length + ' وحدات متاحة';
    if ($('#units-availability-text')) $('#units-availability-text').textContent = activeUnits.length === 2 && canStart(3) && canStart(4) ? 'الوحدتان الثالثة والرابعة متاحتان الآن. اختر الوحدة لبدء اختبار مستقل من 20 سؤالا.' : 'اختر من الوحدات المتاحة وابدأ تدريبك. ستفتح الوحدات الأخرى عند تفعيلها.';
    if ($('#attempt-count')) $('#attempt-count').textContent = history.length;
    $('#units-grid').innerHTML = data.units.map(unit => {
      const available = canStart(unit.id);
      return `<article class="unit-card ${available ? 'active' : 'locked'}" aria-labelledby="unit-title-${unit.id}">
        <div class="unit-card-top"><span class="unit-number" dir="ltr">UNIT ${String(unit.id).padStart(2, '0')}</span><span class="unit-status">${available ? icons.check + ' متاحة الآن' : icons.lock + ' قريبا'}</span></div>
        <h3 id="unit-title-${unit.id}" class="unit-title-en" dir="ltr" lang="en">${escape(unit.title)}</h3>
        <p class="unit-description">${escape(unit.description)}</p>
        <div class="unit-footer"><span class="unit-count">${available ? bankFor(unit.id).questions.length + ' سؤالا في البنك' : 'تضاف أسئلتها لاحقا'}</span>
        ${available ? `<button type="button" class="button button-primary" data-action="start" data-unit="${unit.id}">ابدأ الاختبار</button>` : '<button type="button" class="button button-locked" disabled>غير مفعلة</button>'}</div>
      </article>`;
    }).join('');
    const featured = activeUnits.find(unit => unit.id === data.featuredUnitId) || activeUnits[0];
    const startButton = $('#start-featured-unit');
    startButton.disabled = !featured;
    if (featured) {
      startButton.dataset.unit = featured.id;
      const ordinal = { 3: 'الثالثة', 4: 'الرابعة' }[featured.id] || featured.id;
      $('#featured-button-label').textContent = 'ابدأ اختبار الوحدة ' + ordinal;
      $('#featured-unit-label').textContent = 'UNIT ' + String(featured.id).padStart(2, '0');
      $('#featured-unit-name').textContent = featured.title;
      $('#featured-unit-number').textContent = String(featured.id).padStart(2, '0');
    }
    const banner = $('#resume-banner');
    if (active) {
      banner.hidden = false;
      banner.innerHTML = `<div><strong>أكمل من حيث توقفت</strong><p>الوحدة ${active.unitId} · أجبت عن ${countAnswers(active)} من ${active.questionIds.length} سؤالا${storageWorks ? ' · إجاباتك محفوظة على هذا الجهاز' : ''}</p></div><button class="button button-primary" data-action="resume" type="button">متابعة المحاولة</button>`;
    } else if (!storageWorks) {
      banner.hidden = false;
      banner.innerHTML = '<p>حفظ المتصفح غير متاح حاليا. يمكنك إكمال الاختبار، لكن قد لا تحفظ محاولتك عند إغلاق الصفحة.</p>';
    } else if (bankErrors.length) {
      banner.hidden = false;
      banner.innerHTML = '<p>تعذر تحميل أحد بنوك الأسئلة. أعد تحميل الصفحة أو تحقق من اكتمال ملفات الموقع.</p>';
    } else { banner.hidden = true; banner.innerHTML = ''; }
  }
  async function startAttempt(id) {
    if (!canStart(id)) { toast('هذه الوحدة غير مفعلة حاليا.'); return; }
    const previous = active && active.unitId === id ? active.questionIds : (history.find(attempt => attempt.unitId === id) || {}).questionIds;
    if (active) {
      const proceed = await confirmDialog('بدء محاولة جديدة؟', 'لديك محاولة لم تسلم بعد. ستستبدلها هذه الخطوة بعشرين سؤالا عشوائيا جديدا.', 'ابدأ محاولة جديدة', 'الاحتفاظ بالمحاولة');
      if (!proceed) return;
    }
    active = core.createAttempt(bankFor(id), versionFor(id), data.questionsPerAttempt, previous || []);
    saveActive();
    showView('quiz');
  }
  function promptHTML(question) {
    let prompt = escape(question.prompt);
    if (question.targetText) {
      const target = escape(question.targetText);
      prompt = prompt.replace(target, '<u>' + target + '</u>');
    }
    return prompt;
  }
  function passageHTML(question, bank, review = false) {
    if (!question.passageId) return '';
    const passage = bank.passages[question.passageId];
    return `<details class="passage" ${review ? '' : 'open'}><summary>${icons.book}<span>نص القراءة المرتبط بالسؤال</span></summary><div class="passage-body"><p class="passage-eyebrow" lang="en" dir="ltr">READING PASSAGE</p><div class="passage-text" lang="en" dir="ltr">${escape(passage.text).split(/\n\s*\n/).map(paragraph => '<p>' + paragraph.replace(/\n/g, ' ') + '</p>').join('')}</div></div></details>`;
  }
  function renderQuiz() {
    if (!active) return;
    const questions = questionList(active);
    const current = active.currentIndex;
    const question = questions[current];
    const answered = countAnswers(active);
    const flagged = active.flags.includes(question.id);
    const picked = active.answers[question.id];
    const unit = unitFor(active.unitId);
    $('#quiz-content').innerHTML = `
      <div class="quiz-toolbar"><div><span class="eyebrow">الوحدة ${active.unitId} <span lang="en" dir="ltr">/ ${escape(unit.title)}</span></span><h1>مساحتك للتركيز</h1><p>اختر إجابة واحدة لكل سؤال. يمكنك تعديلها قبل التسليم.</p></div><div class="quiz-toolbar-tools"><span class="timer">${icons.clock}<span id="attempt-timer" dir="ltr">${duration(Date.now() - active.startedAt)}</span><span class="timer-caption">بلا حد زمني</span></span><button class="button button-ghost" data-action="exit" type="button">حفظ والعودة</button></div></div>
      <div class="quiz-layout"><div class="quiz-main">
        <div class="progress-header"><span id="answered-progress" aria-live="polite">أجبت عن <strong>${answered}</strong> من ${questions.length}</span><span>كل سؤال = علامة واحدة</span></div><div class="progress-bar" role="progressbar" aria-label="الأسئلة المجابة" aria-valuemin="0" aria-valuemax="${questions.length}" aria-valuenow="${answered}"><div class="progress-fill" style="width:${answered / questions.length * 100}%"></div></div>
        <article class="question-card"><div class="question-header"><span class="question-counter">السؤال <strong>${current + 1}</strong> / ${questions.length}</span><span class="question-category">${categories[question.category] || categories.other}</span><button class="flag-button ${flagged ? 'is-flagged' : ''}" type="button" data-action="flag" aria-pressed="${flagged}" aria-label="${flagged ? 'إلغاء علامة المراجعة' : 'وضع علامة للمراجعة'}">${icons.flag}<span>${flagged ? 'للمراجعة' : 'راجع لاحقا'}</span></button></div>
        ${passageHTML(question, bankFor(active.unitId))}
        <div class="question-instruction" dir="ltr" lang="en">${escape(question.instruction || "Choose the correct answer.")}</div><h2 class="question-prompt" id="question-prompt" lang="en" dir="ltr">${promptHTML(question)}</h2>
        <fieldset class="options" aria-labelledby="question-prompt"><legend class="sr-only">اختر الإجابة الصحيحة</legend>${question.options.map((option, index) => `<label class="option ${picked === index ? 'selected' : ''}" for="choice-${index}" dir="ltr" lang="en"><input type="radio" id="choice-${index}" name="answer-${escape(question.id)}" value="${index}" ${picked === index ? 'checked' : ''}><span class="option-letter">${core.LETTERS[index]}</span><span class="option-text">${escape(option)}</span><span class="option-mark" aria-hidden="true">${icons.check}</span></label>`).join('')}</fieldset>
        <div class="question-bottom"><button class="text-button" type="button" data-action="clear-answer" ${Number.isInteger(picked) ? '' : 'disabled'}>إلغاء اختياري</button><span>${escape(question.sourceLabel || "بنك الأسئلة")} · سؤال ${question.sourceNumber || question.number}</span></div></article>
        <div class="quiz-actions"><button class="button button-secondary" type="button" data-action="previous" ${current === 0 ? 'disabled' : ''}>السابق</button><span class="question-position">${current + 1} من ${questions.length}</span>${current < questions.length - 1 ? '<button class="button button-primary" type="button" data-action="next">السؤال التالي</button>' : '<button class="button button-primary" type="button" data-action="submit">تسليم الاختبار</button>'}</div>
        <p class="save-status">${storageWorks ? 'تحفظ إجاباتك تلقائيا على هذا الجهاز.' : 'الحفظ غير متاح في هذا المتصفح. أكمل المحاولة قبل إغلاق الصفحة.'}</p>
      </div><aside class="quiz-sidebar"><section class="sidebar-card"><div class="sidebar-heading"><h2>خريطة الأسئلة</h2><span>${questions.length} سؤالا</span></div><p>انتقل إلى أي سؤال بنقرة واحدة.</p><div class="question-nav" aria-label="الانتقال إلى الأسئلة">${questions.map((q, index) => `<button class="question-dot ${current === index ? 'current' : ''} ${Number.isInteger(active.answers[q.id]) ? 'answered' : ''} ${active.flags.includes(q.id) ? 'flagged' : ''}" type="button" data-action="goto" data-index="${index}" ${current === index ? 'aria-current="step"' : ''} aria-label="السؤال ${index + 1}${Number.isInteger(active.answers[q.id]) ? '، تمت الإجابة' : '، دون إجابة'}${active.flags.includes(q.id) ? '، للمراجعة' : ''}">${index + 1}<i aria-hidden="true"></i></button>`).join('')}</div><div class="legend"><span><i class="legend-dot answered"></i>تمت الإجابة</span><span><i class="legend-dot"></i>دون إجابة</span><span><i class="legend-dot flagged"></i>للمراجعة</span></div><div class="submit-summary"><strong id="remaining-count">${questions.length - answered ? questions.length - answered + ' سؤالا دون إجابة' : 'أجبت عن جميع الأسئلة'}</strong><p>ستظهر العلامة والتصحيح بعد التسليم.</p></div><button class="button button-primary button-full" type="button" data-action="submit">تسليم ومشاهدة النتيجة</button></section><section class="study-note"><span class="note-icon">${icons.book}</span><h3>خذ وقتك، أنت هنا لتتعلم</h3><p>اقرأ السؤال جيدا، واستخدم علامة المراجعة للأسئلة التي تريد العودة إليها.</p></section></aside></div>`;
  }
  function updateAnswerUI() {
    const answered = countAnswers(active);
    const id = active.questionIds[active.currentIndex];
    document.querySelectorAll('.option').forEach(label => label.classList.toggle('selected', label.querySelector('input').checked));
    const clearButton = $('[data-action="clear-answer"]');
    if (clearButton) clearButton.disabled = !Number.isInteger(active.answers[id]);
    $('#answered-progress').innerHTML = `أجبت عن <strong>${answered}</strong> من ${active.questionIds.length}`;
    $('.progress-bar').setAttribute('aria-valuenow', answered);
    $('.progress-fill').style.width = answered / active.questionIds.length * 100 + '%';
    $('#remaining-count').textContent = active.questionIds.length - answered ? active.questionIds.length - answered + ' سؤالا دون إجابة' : 'أجبت عن جميع الأسئلة';
    const dot = $(`.question-dot[data-index="${active.currentIndex}"]`);
    dot.classList.toggle('answered', Number.isInteger(active.answers[id]));
    dot.setAttribute('aria-label', `السؤال ${active.currentIndex + 1}، ${Number.isInteger(active.answers[id]) ? 'تمت الإجابة' : 'دون إجابة'}${active.flags.includes(id) ? '، للمراجعة' : ''}`);
    if (!storageWorks) $('.save-status').textContent = 'الحفظ غير متاح في هذا المتصفح. أكمل المحاولة قبل إغلاق الصفحة.';
  }
  function goToQuestion(index) {
    if (!active || !Number.isInteger(index) || index < 0 || index >= active.questionIds.length) return;
    active.currentIndex = index;
    saveActive();
    renderQuiz();
    const questionCard = $('.question-card');
    questionCard.scrollIntoView({ block: 'start', behavior: 'instant' });
    focusHeading('#question-prompt');
  }
  async function submitAttempt() {
    if (!active) return;
    const count = active.questionIds.length;
    const unanswered = count - countAnswers(active);
    const text = unanswered ? `تبقى ${unanswered} من ${count} سؤالا دون إجابة. إذا سلمت الآن، ستحسب الأسئلة غير المجابة بصفر. هل تريد التسليم؟` : 'أجبت عن جميع الأسئلة. بعد التسليم ستظهر علامتك والتصحيح، ولن تتمكن من تغيير الإجابات في هذه المحاولة.';
    const proceed = await confirmDialog('هل أنت جاهز للتصحيح؟', text, 'تسليم وتصحيح', 'العودة للأسئلة');
    if (!proceed || !active) return;
    const completed = { ...active, answers: { ...active.answers }, status: 'completed', completedAt: Date.now() };
    history = [completed, ...history.filter(item => item.id !== completed.id)].slice(0, maxHistory);
    writeStorage(keys.history, history);
    currentResult = completed;
    active = null;
    saveActive();
    filter = 'all';
    showView('results');
  }
  function feedback(result) {
    if (result.percentage === 100) return { title: 'إتقان رائع!', message: 'أجبت عن جميع الأسئلة بشكل صحيح. جرب مجموعة جديدة لتوسع تدريبك.' };
    if (result.percentage >= 80) return { title: 'أداء جميل، واصل التقدم!', message: 'لديك فهم جيد. راجع التفاصيل الصغيرة في الأسئلة التي أخطأت بها.' };
    if (result.percentage >= 50) return { title: 'خطوة جيدة إلى الأمام', message: 'راجع التصحيح بهدوء، ثم جرب محاولة جديدة لتثبيت ما تعلمته.' };
    return { title: 'كل محاولة فرصة للتعلم', message: 'ابدأ بمراجعة الأخطاء وشرح الإجابات. ستساعدك المحاولة التالية على التقدم.' };
  }
  function renderResults() {
    if (!currentResult) return;
    const result = core.grade(questionList(currentResult), currentResult.answers);
    const words = feedback(result);
    const unit = unitFor(currentResult.unitId);
    $('#results-content').innerHTML = `<div class="results-top"><div><span class="eyebrow">نتيجة المحاولة · الوحدة ${unit.id}</span><h1>${words.title}</h1><p>${words.message}</p></div><button class="button button-secondary print-button" type="button" data-action="print">${icons.print} طباعة النتيجة</button></div>
      <section class="score-card" aria-label="ملخص النتيجة"><div class="score-circle" style="--score:${result.percentage}%"><div><span class="score-number" dir="ltr">${result.correct}<small> / ${result.total}</small></span><strong>${result.percentage}%</strong><span>نتيجتك في هذه المحاولة</span></div></div><div class="score-details"><span class="result-unit" dir="ltr" lang="en">UNIT ${unit.id} · ${escape(unit.title)}</span><h2>تعرف على نقاط قوتك،<br>وتعلم من كل إجابة.</h2><div class="result-meta"><span>${icons.clock} <bdi>${duration(currentResult.completedAt - currentResult.startedAt)}</bdi></span><span>${dateLabel(currentResult.completedAt)}</span></div><div class="result-stats"><div class="stat-card correct"><strong>${result.correct}</strong><span>صحيحة</span></div><div class="stat-card incorrect"><strong>${result.incorrect}</strong><span>غير صحيحة</span></div><div class="stat-card unanswered"><strong>${result.unanswered}</strong><span>دون إجابة</span></div></div></div></section>
      <div class="result-actions"><button class="button button-primary" type="button" data-action="start" data-unit="${unit.id}">${icons.refresh} محاولة جديدة · ${data.questionsPerAttempt} سؤالا</button><button class="button button-secondary" type="button" data-action="home">العودة إلى الوحدات</button></div>
      <section class="skills-summary"><h2>أداؤك حسب المهارة</h2><div class="skills-grid">${Object.entries(result.byCategory).map(([category, counts]) => `<div class="skill-item"><div><span>${categories[category] || categories.other}</span><strong dir="ltr">${counts.correct} / ${counts.total}</strong></div><div class="skill-track"><span style="width:${counts.correct / counts.total * 100}%"></span></div></div>`).join('')}</div></section>
      <section class="review-section"><div class="section-heading"><div><span class="eyebrow">التعلم يبدأ من هنا</span><h2 id="review-title">راجع إجاباتك</h2></div><p>إجابتك، والتصحيح، وشرح السبب في مكان واحد.</p></div><div class="review-toolbar" role="group" aria-label="تصفية مراجعة الإجابات">${[['all', 'الكل', result.total], ['incorrect', 'الأخطاء', result.incorrect], ['correct', 'الصحيحة', result.correct], ['unanswered', 'غير المجابة', result.unanswered]].map(([value, label, count]) => `<button class="filter-button ${filter === value ? 'selected' : ''}" type="button" aria-pressed="${filter === value}" data-action="filter" data-filter="${value}">${label} <span>${count}</span></button>`).join('')}</div><p id="review-summary" class="sr-only" aria-live="polite"></p><div id="review-list"></div></section><p class="result-footnote">علامة هذه المحاولة للتدريب الذاتي. كل سؤال له علامة واحدة، ولا يوجد خصم إضافي على الإجابة الخاطئة. ${storageWorks ? 'النتائج محفوظة في هذا المتصفح فقط.' : 'النتائج متاحة خلال هذه الجلسة؛ حفظ المتصفح غير متاح.'}</p>`;
    renderReview(result);
  }
  function renderReview(existingResult) {
    const result = existingResult || core.grade(questionList(currentResult), currentResult.answers);
    const bank = bankFor(currentResult.unitId);
    const items = result.items.filter(item => filter === 'all' || item.status === filter);
    $('#review-summary').textContent = `عرض ${items.length} من ${result.total} إجابة`;
    $('#review-list').innerHTML = items.length ? items.map(item => {
      const q = item.question;
      const allowed = core.accepted(q);
      const selectedText = item.selected === null ? 'لم تختر إجابة' : `${core.LETTERS[item.selected]} — ${q.options[item.selected]}`;
      return `<article class="review-card ${item.status}" data-status="${item.status}"><div class="review-heading"><span class="review-question-number">سؤال ${item.index + 1}</span><span class="question-category">${categories[q.category] || categories.other}</span><span class="answer-status">${item.status === 'correct' ? icons.check : ''}${statusNames[item.status]}</span></div><p class="question-instruction" dir="ltr" lang="en">${escape(q.instruction || "Choose the correct answer.")}</p><h3 class="review-prompt" lang="en" dir="ltr">${promptHTML(q)}</h3>${passageHTML(q, bank, true)}
        <div class="review-options" lang="en" dir="ltr">${q.options.map((option, index) => `<div class="review-option ${allowed.includes(index) ? 'is-correct' : ''} ${item.selected === index && item.status === 'incorrect' ? 'is-wrong' : ''}"><span class="option-letter">${core.LETTERS[index]}</span><span>${escape(option)}</span><small lang="ar" dir="rtl">${allowed.includes(index) ? 'صحيحة' : ''}${item.selected === index ? (allowed.includes(index) ? ' · اختيارك' : 'اختيارك') : ''}</small></div>`).join('')}</div>
        <div class="review-answer ${item.status === 'correct' ? 'correct-answer' : 'wrong-answer'}"><span>إجابتك</span><p ${item.selected === null ? '' : 'dir="ltr" lang="en"'}>${escape(selectedText)}</p></div><div class="review-answer correct-answer"><span>${allowed.length > 1 ? 'الإجابات المقبولة' : 'الإجابة الصحيحة'}</span>${allowed.map(index => `<p lang="en" dir="ltr">${core.LETTERS[index]} — ${escape(q.options[index])}</p>`).join('')}</div><div class="explanation"><strong>لماذا هذه الإجابة؟</strong><p>${escape(q.explanation || 'راجع معنى الجملة والاختيار الصحيح أعلاه.').replace(/\n/g, '<br>')}</p>${(q.auditNote || q.sourceNote) ? `<p class="audit-note">${escape(q.auditNote || q.sourceNote)}</p>` : ''}</div><div class="review-source">${escape(q.sourceLabel || "بنك الأسئلة")} · الوحدة ${currentResult.unitId} · سؤال ${q.sourceNumber || q.number} · صفحة ${q.sourcePage}</div></article>`;
    }).join('') : '<div class="empty-state"><h3>لا توجد إجابات في هذا التصنيف</h3><p>اختر تصنيفا آخر لمراجعة بقية إجاباتك.</p></div>';
    document.querySelectorAll('.filter-button').forEach(button => {
      const selected = button.dataset.filter === filter;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', selected);
    });
  }
  function renderHistory() {
    $('#history-content').innerHTML = `<div class="section-heading history-heading"><div><span class="eyebrow">رحلة تقدمك</span><h1>نتائجي السابقة</h1><p>آخر ${maxHistory} محاولة مكتملة في هذا المتصفح. افتح أي محاولة لمراجعة التصحيح.</p></div>${history.length ? '<button class="button button-ghost" type="button" data-action="clear-history">مسح السجل</button>' : ''}</div>
      ${history.length ? `<div class="history-overview"><div class="stat-card"><strong>${history.length}</strong><span>محاولة محفوظة</span></div><div class="stat-card"><strong>${Math.max(...history.map(attempt => core.grade(questionList(attempt), attempt.answers).percentage))}%</strong><span>أفضل نتيجة</span></div><div class="stat-card"><strong>${Math.round(history.reduce((sum, attempt) => sum + core.grade(questionList(attempt), attempt.answers).percentage, 0) / history.length)}%</strong><span>متوسط النتائج</span></div></div><div class="history-list">${history.map(attempt => {
        const result = core.grade(questionList(attempt), attempt.answers);
        return `<article class="history-card"><div class="history-score" dir="ltr">${result.correct}<small>/${result.total}</small></div><div class="history-details"><h2>الوحدة ${attempt.unitId} · <bdi lang="en">${escape(unitFor(attempt.unitId).title)}</bdi></h2><p>${dateLabel(attempt.completedAt)} · ${result.percentage}%</p></div><button type="button" class="button button-secondary" data-action="open-result" data-id="${escape(attempt.id)}">مراجعة النتيجة</button></article>`;
      }).join('')}</div>` : '<div class="empty-state history-empty"><span class="empty-icon">' + icons.book + '</span><h2>تبدأ رحلتك بمحاولة</h2><p>أكمل اختبار الوحدة الثالثة لتظهر نتيجتك هنا.</p><button class="button button-primary" type="button" data-action="start" data-unit="3">ابدأ أول اختبار</button></div>'}<p class="result-footnote">${storageWorks ? 'هذا السجل محلي على جهازك. لا يرسل النتائج إلى المعلم، ولا ينتقل تلقائيا إلى جهاز آخر.' : 'حفظ المتصفح غير متاح. السجل الحالي مؤقت حتى إغلاق الصفحة.'}</p>`;
  }
  async function handleAction(button) {
    if (button.disabled) return;
    const action = button.dataset.action;
    if (action === 'start') await startAttempt(Number(button.dataset.unit));
    else if (action === 'resume') showView('quiz');
    else if (action === 'home') showView('home');
    else if (action === 'units') { showView('home'); $('#units-section').scrollIntoView({ behavior: 'smooth' }); }
    else if (action === 'history') showView('history');
    else if (action === 'help') await confirmDialog('كيف يعمل الاختبار؟', `اختر الوحدة المتاحة ليبدأ اختبار من ${data.questionsPerAttempt} سؤالا عشوائيا دون تكرار داخل المحاولة. أجب بحرية، وراجع الأسئلة قبل التسليم. تحصل بعدها على علامتك من ${data.questionsPerAttempt} والتصحيح مع شرح مختصر.\n\nيمكن أن تتكرر بعض الأسئلة بين المحاولات، لكن المجموعة الجديدة تختلف عن السابقة. لا يوجد حد زمني. تحفظ المحاولة والنتائج في هذا المتصفح فقط.`, 'فهمت', '');
    else if (action === 'exit') { saveActive(); showView('home'); toast(storageWorks ? 'حفظت المحاولة. يمكنك العودة إليها متى أردت.' : 'المحاولة متاحة في هذه الصفحة، لكن حفظ المتصفح غير متاح.'); }
    else if (action === 'next' && active) goToQuestion(active.currentIndex + 1);
    else if (action === 'previous' && active) goToQuestion(active.currentIndex - 1);
    else if (action === 'goto') goToQuestion(Number(button.dataset.index));
    else if (action === 'flag' && active) {
      const id = active.questionIds[active.currentIndex];
      const remove = active.flags.includes(id);
      active.flags = remove ? active.flags.filter(flag => flag !== id) : [...active.flags, id];
      saveActive();
      button.classList.toggle('is-flagged', !remove);
      button.setAttribute('aria-pressed', !remove);
      button.setAttribute('aria-label', remove ? 'وضع علامة للمراجعة' : 'إلغاء علامة المراجعة');
      button.querySelector('span').textContent = remove ? 'راجع لاحقا' : 'للمراجعة';
      $(`.question-dot[data-index="${active.currentIndex}"]`).classList.toggle('flagged', !remove);
      updateAnswerUI();
      toast(remove ? 'أزيلت علامة المراجعة.' : 'وضع السؤال في قائمة المراجعة.');
    } else if (action === 'clear-answer' && active) {
      delete active.answers[active.questionIds[active.currentIndex]];
      saveActive();
      document.querySelectorAll('.options input').forEach(input => { input.checked = false; });
      updateAnswerUI();
    } else if (action === 'submit') await submitAttempt();
    else if (action === 'filter') { filter = button.dataset.filter; renderReview(); }
    else if (action === 'open-result') {
      currentResult = history.find(attempt => attempt.id === button.dataset.id);
      filter = 'all'; showView('results');
    } else if (action === 'print') window.print();
    else if (action === 'clear-history') {
      const proceed = await confirmDialog('مسح سجل النتائج؟', 'ستحذف النتائج المحفوظة على هذا الجهاز. لن تحذف المحاولة التي لم تسلمها بعد.', 'مسح السجل', 'تراجع');
      if (proceed) { history = []; currentResult = null; writeStorage(keys.history, history); renderHistory(); focusHeading('#history-view h1'); toast('مسح سجل النتائج.'); }
    }
  }
  function boot() {
    if (!data || !core) throw new Error('Application files are incomplete.');
    data.units.filter(unit => unit.active).forEach(unit => {
      try { core.validateBank(bankFor(unit.id), data.questionsPerAttempt); }
      catch (_) { bankErrors.push(unit.id); }
    });
    try { localStorage.setItem('highnote-storage-check', '1'); localStorage.removeItem('highnote-storage-check'); }
    catch (_) { storageWorks = false; }
    active = safeAttempt(readStorage(keys.active, null), false);
    const savedHistory = readStorage(keys.history, []);
    history = (Array.isArray(savedHistory) ? savedHistory : []).map(raw => safeAttempt(raw, true)).filter(Boolean).slice(0, maxHistory);
    currentResult = history[0] || null;
    document.addEventListener('click', event => {
      const button = event.target.closest('[data-action]');
      if (!button) return;
      event.preventDefault();
      handleAction(button).catch(() => toast('تعذر إكمال الخطوة. حاول مرة أخرى.'));
    });
    document.addEventListener('change', event => {
      const input = event.target;
      if (!active || currentView !== 'quiz' || !input.matches('.options input[type="radio"]')) return;
      const value = Number(input.value);
      const currentQuestion = questionList(active)[active.currentIndex];
      if (!Number.isInteger(value) || value < 0 || value >= currentQuestion.options.length) return;
      active.answers[active.questionIds[active.currentIndex]] = value;
      saveActive(); updateAnswerUI();
    });
    // Every edit is saved immediately. Never overwrite newer work from another
    // tab with an old snapshot on pagehide or visibilitychange.
    window.addEventListener('storage', event => {
      if (event.key === keys.history || event.key === null) {
        const incoming = readStorage(keys.history, []);
        history = (Array.isArray(incoming) ? incoming : []).map(raw => safeAttempt(raw, true)).filter(Boolean).slice(0, maxHistory);
        if (currentView === 'history') renderHistory();
      }
      if (event.key === keys.active || event.key === null) {
        active = safeAttempt(readStorage(keys.active, null), false);
        if (currentView === 'quiz') {
          if (active) renderQuiz();
          else showView('home');
          toast('تم تحديث المحاولة من نافذة أخرى.');
        } else if (currentView === 'home') renderHome();
      }
    });
    window.addEventListener('beforeprint', () => {
      if (currentView === 'results') {
        $('#results-view').classList.add('printing');
        document.querySelectorAll('#review-list details').forEach(details => {
          details.dataset.wasOpen = details.open ? '1' : '0'; details.open = true;
        });
        if (filter !== 'all') { document.body.dataset.printFilter = filter; filter = 'all'; renderReview(); document.querySelectorAll('#review-list details').forEach(details => { details.open = true; }); }
      }
    });
    window.addEventListener('afterprint', () => {
      if (currentView === 'results') {
        if (document.body.dataset.printFilter) { filter = document.body.dataset.printFilter; delete document.body.dataset.printFilter; }
        renderReview(); $('#results-view').classList.remove('printing');
      }
    });
    setInterval(() => { if (active && currentView === 'quiz' && $('#attempt-timer')) $('#attempt-timer').textContent = duration(Date.now() - active.startedAt); }, 1000);
    const route = location.hash.slice(1);
    showView(['quiz', 'results', 'history'].includes(route) ? route : 'home', { focus: false, scroll: false });
  }
  try { boot(); }
  catch (_) {
    const target = $('#main-content') || document.body;
    target.innerHTML = '<section class="empty-state"><h1>ملفات الموقع غير مكتملة</h1><p>تحقق من رفع مجلدي assets وdata مع ملف index.html، ثم أعد تحميل الصفحة.</p></section>';
  }
})();
