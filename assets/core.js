(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.QuizCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const LETTERS = ['A', 'B', 'C', 'D'];
  function random() {
    if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
      const value = new Uint32Array(1);
      globalThis.crypto.getRandomValues(value);
      return value[0] / 4294967296;
    }
    return Math.random();
  }
  function shuffle(items, rng = random) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }
  function sample(questions, count = 20, previousIds = [], rng = random) {
    if (!Array.isArray(questions) || !Number.isInteger(count) || count < 1 || questions.length < count) {
      throw new Error('Not enough questions for this attempt.');
    }
    if (new Set(questions.map(q => q.id)).size !== questions.length) throw new Error('Duplicate question IDs.');
    const shuffled = shuffle(questions, rng);
    const selected = shuffled.slice(0, count);
    // Ensure a fresh set on the next attempt, even with a deterministic random source.
    const previous = new Set(previousIds);
    if (questions.length > count && previous.size === count && selected.every(q => previous.has(q.id))) {
      selected[count - 1] = shuffled.slice(count).find(q => !previous.has(q.id));
    }
    return selected;
  }
  function accepted(q) {
    return Array.isArray(q.acceptedAnswers) && q.acceptedAnswers.length ? q.acceptedAnswers : [q.answer];
  }
  function grade(questions, answers) {
    const byCategory = {};
    const items = questions.map((question, index) => {
      const value = answers && Object.prototype.hasOwnProperty.call(answers, question.id) ? answers[question.id] : null;
      const selected = Number.isInteger(value) && value >= 0 && value < question.options.length ? value : null;
      const status = selected === null ? 'unanswered' : (accepted(question).includes(selected) ? 'correct' : 'incorrect');
      const category = question.category || 'other';
      if (!byCategory[category]) byCategory[category] = { total: 0, correct: 0 };
      byCategory[category].total += 1;
      if (status === 'correct') byCategory[category].correct += 1;
      return { question, index, selected, status };
    });
    const correct = items.filter(x => x.status === 'correct').length;
    const incorrect = items.filter(x => x.status === 'incorrect').length;
    const unanswered = items.length - correct - incorrect;
    return { total: items.length, correct, incorrect, unanswered, percentage: items.length ? Math.round(correct / items.length * 100) : 0, items, byCategory };
  }
  function validateBank(bank, count = 20) {
    if (!bank || !Array.isArray(bank.questions) || bank.questions.length < count) throw new Error('Question bank is unavailable.');
    const ids = new Set();
    bank.questions.forEach(q => {
      if (typeof q.id !== 'string' || !q.id || ids.has(q.id)) throw new Error('Invalid or duplicate question ID.');
      ids.add(q.id);
      if (typeof q.prompt !== 'string' || !q.prompt.trim()) throw new Error('Missing question text: ' + q.id);
      if (!Array.isArray(q.options) || q.options.length < 2 || q.options.length > 4 || q.options.some(x => typeof x !== 'string' || !x.trim())) throw new Error('Invalid choices: ' + q.id);
      if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer >= q.options.length) throw new Error('Invalid answer: ' + q.id);
      if (accepted(q).some(x => !Number.isInteger(x) || x < 0 || x >= q.options.length) || !accepted(q).includes(q.answer)) throw new Error('Invalid accepted answers: ' + q.id);
      if (q.passageId && !(bank.passages && bank.passages[q.passageId] && bank.passages[q.passageId].text)) throw new Error('Missing reading passage: ' + q.id);
    });
    return true;
  }
  function createAttempt(bank, version, count = 20, previousIds = [], now = Date.now()) {
    validateBank(bank, count);
    const id = typeof globalThis.crypto !== 'undefined' && globalThis.crypto.randomUUID ? globalThis.crypto.randomUUID() : String(now) + '-' + Math.random().toString(36).slice(2);
    return { id, version, unitId: bank.id, status: 'active', questionIds: sample(bank.questions, count, previousIds).map(q => q.id), answers: {}, flags: [], currentIndex: 0, startedAt: now, updatedAt: now };
  }
  function sanitizeAttempt(raw, bank, version, count = 20, completed = false) {
    if (!raw || raw.version !== version || raw.unitId !== bank.id || typeof raw.id !== 'string' || !raw.id || raw.id.length > 120) return null;
    if (!Array.isArray(raw.questionIds) || raw.questionIds.length !== count || new Set(raw.questionIds).size !== count) return null;
    const lookup = new Map(bank.questions.map(q => [q.id, q]));
    if (raw.questionIds.some(id => !lookup.has(id))) return null;
    if (raw.status !== (completed ? 'completed' : 'active')) return null;
    if (!Number.isFinite(raw.startedAt) || raw.startedAt <= 0 || raw.startedAt > Date.now() + 60000) return null;
    if (completed && (!Number.isFinite(raw.completedAt) || raw.completedAt < raw.startedAt || raw.completedAt > Date.now() + 60000)) return null;
    const answers = {};
    const original = raw.answers && typeof raw.answers === 'object' ? raw.answers : {};
    raw.questionIds.forEach(id => {
      const a = Object.prototype.hasOwnProperty.call(original, id) ? original[id] : null;
      if (Number.isInteger(a) && a >= 0 && a < lookup.get(id).options.length) answers[id] = a;
    });
    return {
      id: raw.id, version, unitId: bank.id, status: completed ? 'completed' : 'active',
      questionIds: raw.questionIds.slice(), answers,
      flags: [...new Set(Array.isArray(raw.flags) ? raw.flags.filter(id => raw.questionIds.includes(id)) : [])],
      currentIndex: Number.isInteger(raw.currentIndex) ? Math.min(count - 1, Math.max(0, raw.currentIndex)) : 0,
      startedAt: raw.startedAt, updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : raw.startedAt,
      ...(completed ? { completedAt: raw.completedAt } : {})
    };
  }
  return Object.freeze({ LETTERS, random, shuffle, sample, accepted, grade, validateBank, createAttempt, sanitizeAttempt });
});
