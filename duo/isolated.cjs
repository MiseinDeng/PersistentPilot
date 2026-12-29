'use strict';
// Configuration shared by the explicitly selected live adapter.
const assert=require('node:assert/strict');
const MODEL='gpt-6-luna',EFFORT='low';
// Leave ordinary proxy reconnects to the signed-in CLI. Host startup and a
// model turn have separate ceilings. These are wall time, never vehicle time.
const timing={rpcMs:180000,turnMs:480000,backoffMs:[15000,30000,60000,120000,180000]};
const startupConfig={model_reasoning_effort:EFFORT,model_reasoning_summary:'none',web_search:'disabled',
  'memories.use_memories':false,'memories.generate_memories':false,'skills.include_instructions':false,
  project_doc_max_bytes:0};
const options={ephemeral:true,isolatedDynamicTools:true,allowProviderModelFallback:false,
  baseInstructions:'你是虚构车载模拟环境中的中文助手澜行。',
  developerInstructions:'只根据当前这份输入作答。车辆操作只向模拟器提出，按要求返回 JSON。',
  model:MODEL,environments:[],selectedCapabilityRoots:[],dynamicTools:[],sandbox:'read-only',approvalPolicy:'never',
  config:startupConfig};
const flags=['app-server','--stdio',...['memories','apps','plugins','shell_tool','image_generation','computer_use','multi_agent'].flatMap(x=>['--disable',x])];
function verify(s){
  assert.equal(s.model,MODEL,'model mismatch');
  assert.equal(s.reasoningEffort,EFFORT,'effort mismatch');
  assert.equal(s.isolatedDynamicTools,true,'host did not confirm isolation');
  assert.equal(s.ephemeral,true,'thread is persistent or unspecified');
  assert.equal(s.instructionSourceCount,0,'extra instruction file(s) present or unspecified');
  assert.equal(s.sandbox,'readOnly','read-only mode not confirmed');
  assert.equal(s.approvalPolicy,'never','approval mode differs');
  assert.equal(s.initialTurns,0,'inherited turns or missing field');
}
module.exports={options,flags,verify,MODEL,EFFORT,timing};
