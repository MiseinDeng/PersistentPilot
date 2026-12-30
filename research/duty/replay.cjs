'use strict';
// Keep the original verification entry points and combine the two cohorts here.
const assert=require('node:assert/strict');
const {verify,show}=require('./verify.cjs');

function run(key){
  const first=verify(),second=require('./review.cjs').verify(first);
  if(key)return show(Object.hasOwn(first.records,key)?first:second,key);
  const {stories}=require('./records.json');
  const {cases}=require('./pairs.cjs').audit(stories,first.pages,require('./earlier.json'));
  const {details}=require('./late.cjs').audit(stories,first.pages);
  const {groups}=second.report;
  const correct=Object.fromEntries(Object.entries(groups).map(([arm,r])=>[arm,r.right]));
  assert.deepEqual(correct,{base:4,blind:5,seen:4,revise:4,repair:4,direct:6,raw:11});
  return {stories:stories.length,questionsPerArm:stories.length*2,correct,
    originalTurns:first.report.total.n,exploratoryTurns:second.report.total.n,
    offlinePairs:cases.length,offlineSelections:details.length};
}
if(require.main===module){
  const args=process.argv.slice(2);
  assert(!args.length||(args.length===2&&args[0]==='--case'),'Use --case KEY or no arguments.');
  console.log(JSON.stringify(run(args[1]),null,2));
}
module.exports={run};
