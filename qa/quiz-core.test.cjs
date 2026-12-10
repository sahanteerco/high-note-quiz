'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const projectRoot = process.env.HIGHNOTE_PROJECT || path.resolve(__dirname, '..');
const bankPath = process.env.HIGHNOTE_BANK || path.resolve(__dirname, '../data/unit-3.json');
const core = require(path.join(projectRoot, 'assets/core.js'));
const bank = JSON.parse(fs.readFileSync(bankPath, 'utf8'));
const VERSION = 'test-content-v1';
const clone = obj => JSON.parse(JSON.stringify(obj));
const signature = questions => questions.map(q => typeof q === 'string' ? q : q.id).sort().join('|');
const byId = new Map(bank.questions.map(q => [q.id, q]));
function rngFor(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6D2B79F5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function wrongAnswer(q) { return q.options.map((_, i) => i).find(choice => !core.accepted(q).includes(choice)); }
function freshRaw() {
  return {
    id: 'audit-attempt', version: VERSION, unitId: bank.id, status: 'active',
    questionIds: bank.questions.slice(0, 20).map(q => q.id), answers: {}, flags: [],
    currentIndex: 0, startedAt: Date.now() - 120000, updatedAt: Date.now() - 30000
  };
}

test('The new bank is exactly Ali2 Unit3 all150 plus HighNote reading-only27', () => {
  assert.equal(bank.id, 3);
  assert.equal(bank.questions.length, 177);
  assert.equal(core.validateBank(bank), true);
  const ali = bank.questions.filter(q => q.sourceId === 'ali2');
  const reading = bank.questions.filter(q => q.sourceId === 'highnote');
  assert.equal(ali.length, 150);
  assert.equal(reading.length, 27);
  assert.deepEqual(ali.map(q => q.sourceNumber).sort((a,b)=>a-b), Array.from({length:150},(_,i)=>i+1));
  assert.deepEqual(reading.map(q => q.sourceNumber).sort((a,b)=>a-b), Array.from({length:27},(_,i)=>i+44));
  assert.equal(new Set(bank.questions.map(q => q.id)).size, 177);
  assert.equal(bank.questions.reduce((sum,q)=>sum+q.options.length,0), 675);
  assert.deepEqual([2,3,4].map(n=>bank.questions.filter(q=>q.options.length===n).length), [6,21,150]);
  assert.equal(Object.keys(bank.passages).length, 13);
  for (const q of bank.questions) {
    assert.ok(q.options.length>=2 && q.options.length<=4);
    assert.ok(q.explanation && q.explanation.trim().length>15, `${q.id}: missing explanation`);
    assert.ok(q.instruction && q.instruction.trim(), `${q.id}: missing standalone instruction`);
    assert.equal(q.sourceAnswer, q.answer, `${q.id}: source key mismatch`);
    assert.ok(core.accepted(q).includes(q.sourceAnswer));
    assert.ok(!q.options.some(option=>/[✅✔☑]/u.test(option)), `${q.id}: answer leak`);
    if(q.sourceId === 'highnote') {
      assert.equal(q.category,'reading');
      assert.ok(q.passageId && bank.passages[q.passageId]?.text.length>100);
    }
  }
});

test('5,000 random attempts each have exactly 20 unique eligible questions; all 177 are reachable', () => {
  const rng = rngFor(0x20261207);
  const counts = new Map(bank.questions.map(q => [q.id, 0]));
  const originalOrder = bank.questions.map(q => q.id);
  let previous = [];
  for (let draw = 0; draw < 5000; draw += 1) {
    const selected = core.sample(bank.questions, 20, previous, rng);
    assert.equal(selected.length, 20);
    assert.equal(new Set(selected.map(q => q.id)).size, 20);
    assert.notEqual(signature(selected), signature(previous), `Repeated set at draw ${draw}`);
    for (const q of selected) {
      assert.ok(byId.has(q.id));
      counts.set(q.id, counts.get(q.id) + 1);
    }
    previous = selected.map(q => q.id);
  }
  for (const [id, frequency] of counts) assert.ok(frequency > 0, `${id} was never selected`);
  assert.deepEqual(bank.questions.map(q => q.id), originalOrder, 'Sampling mutated the master bank');
  const values = [...counts.values()];
  console.log(`Sampling evidence: 100,000 question selections; all 177 reached; frequency range ${Math.min(...values)}–${Math.max(...values)}.`);
});

test('A repeated RNG stream still cannot produce the identical set on the immediate next attempt', () => {
  for (const randomValue of [0, 0.5, 0.999999999]) {
    const first = core.sample(bank.questions, 20, [], () => randomValue);
    const second = core.sample(bank.questions, 20, first.map(q => q.id), () => randomValue);
    assert.equal(second.length, 20);
    assert.equal(new Set(second.map(q => q.id)).size, 20);
    assert.notEqual(signature(first), signature(second));
  }
});

test('Malformed sample requests and duplicate IDs fail rather than creating an invalid exam', () => {
  for (const count of [0, -1, 1.5, bank.questions.length + 1, NaN]) assert.throws(() => core.sample(bank.questions, count));
  assert.throws(() => core.sample(null, 20));
  const repeated = bank.questions.slice(); repeated[1] = repeated[0];
  assert.throws(() => core.sample(repeated, 20), /Duplicate/);
});

test('Perfect, all-wrong and all-blank papers produce the expected scores', () => {
  const qs = bank.questions.slice(0, 20);
  const perfect = Object.fromEntries(qs.map(q => [q.id, q.answer]));
  const wrong = Object.fromEntries(qs.map(q => [q.id, wrongAnswer(q)]));
  const a = core.grade(qs, perfect);
  assert.deepEqual([a.total, a.correct, a.incorrect, a.unanswered, a.percentage], [20, 20, 0, 0, 100]);
  const b = core.grade(qs, wrong);
  assert.deepEqual([b.total, b.correct, b.incorrect, b.unanswered, b.percentage], [20, 0, 20, 0, 0]);
  const c = core.grade(qs, {});
  assert.deepEqual([c.total, c.correct, c.incorrect, c.unanswered, c.percentage], [20, 0, 0, 20, 0]);
});

test('Mixed grading distinguishes wrong from blank and gives one mark per correct question', () => {
  const qs = core.sample(bank.questions, 20, [], rngFor(53));
  const answers = {};
  qs.slice(0, 7).forEach(q => { answers[q.id] = core.accepted(q).at(-1); });
  qs.slice(7, 16).forEach(q => { answers[q.id] = wrongAnswer(q); });
  const result = core.grade(qs, answers);
  assert.deepEqual([result.total, result.correct, result.incorrect, result.unanswered, result.percentage], [20, 7, 9, 4, 35]);
  assert.equal(result.items.filter(item => item.status === 'correct').length, 7);
  assert.equal(result.items.filter(item => item.status === 'incorrect').length, 9);
  assert.equal(result.items.filter(item => item.status === 'unanswered').length, 4);
  assert.equal(Object.values(result.byCategory).reduce((sum, item) => sum + item.total, 0), 20);
  assert.equal(Object.values(result.byCategory).reduce((sum, item) => sum + item.correct, 0), 7);
  assert.deepEqual(qs.map(q => q.id), result.items.map(item => item.question.id));
});

test('All 675 question-choice pairs grade correctly, with original two/three/four choices', () => {
  let pairs=0;
  for(const q of bank.questions) {
    for(let choice=0;choice<q.options.length;choice++) {
      const result=core.grade([q],{[q.id]:choice});
      assert.equal(result.correct,core.accepted(q).includes(choice)?1:0,`${q.id} option${choice}`);
      assert.equal(result.incorrect,core.accepted(q).includes(choice)?0:1);
      assert.equal(result.unanswered,0);
      pairs++;
    }
    const outside=core.grade([q],{[q.id]:q.options.length});
    assert.deepEqual([outside.correct,outside.incorrect,outside.unanswered],[0,0,1]);
  }
  assert.equal(pairs,675);
});

test('Two- and three-choice banks validate and reject answers for nonexistent options', () => {
  for(const count of [2,3]) {
    const q=bank.questions.find(q=>q.options.length===count);
    const mini={...bank,questions:[q]};
    assert.equal(core.validateBank(mini,1),true);
    const bad=clone(mini);bad.questions[0].answer=count;bad.questions[0].acceptedAnswers=[count];
    assert.throws(()=>core.validateBank(bad,1));
    const attempt=core.createAttempt(mini,VERSION,1);
    attempt.answers[q.id]=count;
    assert.deepEqual(core.sanitizeAttempt(attempt,mini,VERSION,1).answers,{});
  }
});

test('Invalid or inherited answers are blanks and cannot add marks', () => {
  const q = bank.questions[0];
  for (const answer of [-1, 4, 999, '1', 1.5, NaN, Infinity, null, undefined, true, {}, []]) {
    const result = core.grade([q], { [q.id]: answer });
    assert.deepEqual([result.correct, result.incorrect, result.unanswered], [0, 0, 1]);
  }
  assert.equal(core.grade([q], Object.create({ [q.id]: q.answer })).unanswered, 1);
  assert.equal(core.grade([q], { 'forged-id': q.answer }).unanswered, 1);
  assert.equal(core.grade([], {}).percentage, 0);
});

test('A new attempt has a valid resumable twenty-question state', () => {
  const now = Date.now();
  const attempt = core.createAttempt(bank, VERSION, 20, [], now);
  assert.equal(attempt.status, 'active');
  assert.equal(attempt.questionIds.length, 20);
  assert.equal(new Set(attempt.questionIds).size, 20);
  assert.deepEqual(attempt.answers, {});
  assert.deepEqual(attempt.flags, []);
  assert.equal(attempt.currentIndex, 0);
  assert.equal(attempt.startedAt, now);
  assert.deepEqual(core.sanitizeAttempt(attempt, bank, VERSION), attempt);
});

test('Resume retains legitimate work, strips invalid values and foreign fields, and makes defensive copies', () => {
  const raw = freshRaw();
  const [a, b, c, d, e, f] = raw.questionIds;
  raw.answers = { [a]: 0, [b]: 3, [c]: '2', [d]: 4, [e]: -1, [f]: 1.2, 'outside-the-paper': 1 };
  raw.flags = [a, a, b, 'outside-the-paper', null, 3];
  raw.currentIndex = 900;
  raw.score = 100;
  raw.questions = [{ answer: 'forged' }];
  const restored = core.sanitizeAttempt(raw, bank, VERSION);
  assert.deepEqual(restored.answers, { [a]: 0, [b]: 3 });
  assert.deepEqual(restored.flags, [a, b]);
  assert.equal(restored.currentIndex, 19);
  assert.ok(!('score' in restored));
  assert.ok(!('questions' in restored));
  assert.notEqual(restored.answers, raw.answers);
  assert.notEqual(restored.questionIds, raw.questionIds);
  assert.notEqual(restored.flags, raw.flags);
  raw.answers[a] = 2; raw.questionIds[0] = 'forged';
  assert.equal(restored.answers[a], 0);
  assert.equal(restored.questionIds[0], a);
});

test('Resume rejects stale versions, wrong units, malformed IDs, duplicate IDs and impossible times', () => {
  const invalid = [
    raw => { raw.version = 'old'; }, raw => { raw.unitId = 2; }, raw => { raw.id = ''; },
    raw => { raw.id = 'x'.repeat(121); }, raw => { raw.id = 7; },
    raw => { raw.questionIds.pop(); }, raw => { raw.questionIds.push('forged'); },
    raw => { raw.questionIds[1] = raw.questionIds[0]; }, raw => { raw.questionIds[1] = 'nonexistent'; },
    raw => { raw.questionIds = {}; }, raw => { raw.status = 'completed'; },
    raw => { raw.startedAt = 0; }, raw => { raw.startedAt = -1; },
    raw => { raw.startedAt = NaN; }, raw => { raw.startedAt = '100'; },
    raw => { raw.startedAt = Date.now() + 120000; }
  ];
  for (const change of invalid) {
    const raw = freshRaw(); change(raw);
    assert.equal(core.sanitizeAttempt(raw, bank, VERSION), null);
  }
  for (const raw of [null, undefined, 5, 'bad', {}, []]) assert.equal(core.sanitizeAttempt(raw, bank, VERSION), null);
});

test('Resume safely handles missing answer/flag payloads and clamps navigation', () => {
  for (const payload of [null, undefined, 3, 'bad', [], true]) {
    const raw = freshRaw(); raw.answers = payload; raw.flags = payload;
    assert.deepEqual(core.sanitizeAttempt(raw, bank, VERSION).answers, {});
    assert.deepEqual(core.sanitizeAttempt(raw, bank, VERSION).flags, []);
  }
  for (const index of [-10, 1.5, '10', null, NaN]) {
    const raw = freshRaw(); raw.currentIndex = index;
    assert.equal(core.sanitizeAttempt(raw, bank, VERSION).currentIndex, 0);
  }
});

test('Completed papers can be restored only with valid completion timestamps and still regrade correctly', () => {
  const raw = freshRaw(); raw.status = 'completed'; raw.completedAt = Date.now() - 1000;
  raw.questionIds.forEach(id => { raw.answers[id] = core.accepted(byId.get(id))[0]; });
  const restored = core.sanitizeAttempt(raw, bank, VERSION, 20, true);
  assert.ok(restored);
  assert.equal(core.grade(restored.questionIds.map(id => byId.get(id)), restored.answers).correct, 20);
  assert.equal(core.sanitizeAttempt(raw, bank, VERSION, 20, false), null);
  for (const timestamp of [undefined, raw.startedAt - 1, Date.now() + 120000, NaN, Infinity, '100']) {
    const broken = { ...raw, completedAt: timestamp };
    assert.equal(core.sanitizeAttempt(broken, bank, VERSION, 20, true), null);
  }
});

test('Invalid bank IDs, choices, answers and missing passage links fail validation', () => {
  const mutators = [
    x => { x.questions[1].id = x.questions[0].id; },
    x => { x.questions[0].id = ''; }, x => { x.questions[0].prompt = ' '; },
    x => { x.questions[0].options = ["Only one"]; }, x => { x.questions[0].options[0] = ''; },
    x => { x.questions[0].answer = 4; }, x => { x.questions[0].answer = '1'; },
    x => { x.questions[0].acceptedAnswers = [(x.questions[0].answer + 1) % x.questions[0].options.length]; }, x => { x.questions[0].acceptedAnswers = [1, -1]; },
    x => { x.questions[43].passageId = 'missing'; }
  ];
  for (const change of mutators) {
    const changed = clone(bank); change(changed);
    assert.throws(() => core.validateBank(changed));
  }
});
