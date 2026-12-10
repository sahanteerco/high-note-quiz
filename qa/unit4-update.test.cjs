'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const core = require(path.join(root, 'assets/core.js'));
const json = name => JSON.parse(fs.readFileSync(path.join(root,name),'utf8'));
const config = json('data/units.json');
const bank = json('data/unit-4.json');
const previous = json('data/unit-3.json');
const sourceKey = json('qa/unit4-source-key.json');
const alternatives = {30:[0,2],33:[1,2],36:[0,2],42:[0,3],46:[0,2],98:[0,2],99:[0,1,2],121:[1,2],122:[0,2],128:[1,2]};
const signature = values => values.map(q=>typeof q==='string'?q:q.id).sort().join('|');
function rngFor(seed) {let s=seed>>>0;return()=>{s+=0x6D2B79F5;let t=s;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}

test('The release activates only Units3/4 and its browser bundle contains both exact banks',()=>{
 assert.deepEqual(config.units.filter(u=>u.active).map(u=>u.id),[3,4]);
 assert.equal(config.featuredUnitId,4);assert.equal(config.questionsPerAttempt,20);
 const scope={window:{}};vm.runInNewContext(fs.readFileSync(path.join(root,'data/bank.js'),'utf8'),scope);
 const bundled=JSON.parse(JSON.stringify(scope.window.HIGH_NOTE_DATA));
 assert.deepEqual(bundled.banks['3'],previous);assert.deepEqual(bundled.banks['4'],bank);
 assert.equal(bundled.version,config.version);assert.equal(previous.questions.length+bank.questions.length,326);
});

test('Unit4 contains all141 Ali questions plus exactly8 HighNote reading questions and4 passages',()=>{
 assert.equal(bank.id,4);assert.equal(bank.questions.length,149);assert.equal(core.validateBank(bank),true);
 const ali=bank.questions.filter(q=>q.sourceId==='ali2'),hn=bank.questions.filter(q=>q.sourceId==='highnote');
 assert.deepEqual(ali.map(q=>q.sourceNumber).sort((a,b)=>a-b),Array.from({length:141},(_,i)=>i+1));
 assert.deepEqual(hn.map(q=>q.sourceNumber).sort((a,b)=>a-b),[58,59,60,61,62,63,64,65]);
 assert.equal(new Set(bank.questions.map(q=>q.id)).size,149);
 assert.deepEqual([2,3,4].map(n=>bank.questions.filter(q=>q.options.length===n).length),[19,47,83]);
 assert.equal(bank.questions.reduce((n,q)=>n+q.options.length,0),511);
 assert.equal(Object.keys(bank.passages).length,4);
 for(const q of bank.questions){
  assert.ok(q.instruction?.trim() && q.explanation?.length>15,q.id);
  assert.ok(!q.targetText || q.prompt.includes(q.targetText),q.id);
  assert.ok(q.sourcePrompt && q.sourceOptions.length===q.options.length,q.id);
  if(q.sourceId==='highnote'){assert.equal(q.category,'reading');assert.ok(bank.passages[q.passageId]?.text.length>100);}
 }
});

test('All149 source keys match the independently transcribed fixture; accepted alternatives are explicit',()=>{
 for(const q of bank.questions){
  assert.equal(q.sourceAnswer,sourceKey[q.sourceId][q.sourceNumber],q.id);
  assert.equal(q.answer,q.sourceAnswer,q.id);
  assert.deepEqual(q.acceptedAnswers,q.sourceId==='ali2'&&alternatives[q.sourceNumber]||[q.sourceAnswer],q.id);
  if(q.acceptedAnswers.length>1)assert.ok(q.auditNote?.length>20,q.id);
 }
});

test('All511 choices grade correctly, including legitimate alternatives and questions with two choices',()=>{
 for(const q of bank.questions){
  const expected=q.sourceId==='ali2'&&alternatives[q.sourceNumber]||[sourceKey[q.sourceId][q.sourceNumber]];
  for(let answer=0;answer<q.options.length;answer++){
   const result=core.grade([q],{[q.id]:answer});
   assert.equal(result.correct,Number(expected.includes(answer)),`${q.id}:${answer}`);
   assert.equal(result.incorrect,Number(!expected.includes(answer)));assert.equal(result.unanswered,0);
  }
  assert.equal(core.grade([q],{[q.id]:q.options.length}).unanswered,1,q.id);
 }
});

test('5,000 Unit4 attempts draw20 unique questions only from Unit4, without modifying either bank',()=>{
 const rng=rngFor(0x20261209), counts=new Map(bank.questions.map(q=>[q.id,0]));
 const before=JSON.stringify(bank);let last=[];
 for(let i=0;i<5000;i++){
  const chosen=core.sample(bank.questions,20,last,rng);
  assert.equal(chosen.length,20);assert.equal(new Set(chosen.map(q=>q.id)).size,20);
  assert.notEqual(signature(chosen),signature(last));
  for(const q of chosen){assert.ok(counts.has(q.id));assert.ok(!previous.questions.some(old=>old.id===q.id));counts.set(q.id,counts.get(q.id)+1);}
  last=chosen.map(q=>q.id);
 }
 assert.equal(JSON.stringify(bank),before);assert.ok([...counts.values()].every(n=>n>0));
 console.log(`Unit4 sampling: 100,000 selections; all149 reached; frequency range ${Math.min(...counts.values())}–${Math.max(...counts.values())}.`);
});

test('Unit3 content and version are unchanged; existing Unit3 work remains restorable after the update',()=>{
 const hash=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'data/unit-3.json'))).digest('hex');
 assert.equal(hash,'887f9e016ba95d603bd0ef2cefa7997fa071ed0851271d6341b6472bceb92c41');
 assert.equal(previous.version,'2026-12-07-u3-ali150-hn27-v2');
 const old=core.createAttempt(previous,previous.version,20);
 old.answers[old.questionIds[0]]=0;
 const restored=core.sanitizeAttempt(old,previous,previous.version,20,false);
 assert.ok(restored);assert.deepEqual(restored.answers,old.answers);
 assert.equal(core.sanitizeAttempt(old,bank,bank.version,20,false),null);
});

test('Unit4 content revisions and foreign-unit IDs cannot silently resume against the wrong bank',()=>{
 const attempt=core.createAttempt(bank,bank.version,20);assert.ok(core.sanitizeAttempt(attempt,bank,bank.version,20,false));
 assert.equal(core.sanitizeAttempt({...attempt,version:'stale'},bank,bank.version,20,false),null);
 const mixed={...attempt,questionIds:attempt.questionIds.slice()};mixed.questionIds[0]=previous.questions[0].id;
 assert.equal(core.sanitizeAttempt(mixed,bank,bank.version,20,false),null);
});
