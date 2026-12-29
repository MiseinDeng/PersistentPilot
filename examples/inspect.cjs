'use strict';
// A transport fixture, not a model. It reads only the data passed to generate().
const assert=require('node:assert/strict');
const {Journey}=require('../journey/host.cjs');
const {say}=require('../journey/controls.cjs');
async function inspect(){
  const inputs=[],released=[];
  const model={
    async generate({role,thread,prompt,tools,invoke,signal}){
      signal.throwIfAborted();
      const parts=JSON.parse(prompt);
      const run=thread??'demo-'+(inputs.length+1);
      inputs.push({role,thread:run,parts,tools:tools.map(t=>t.name)});
      if(role==='side'){
        assert(!tools.some(t=>t.name==='set_temperature'));
        const source=parts.共同经历.本次补入.find(r=>r[3].includes('蓝色文件夹'));
        assert(source);
        return {thread:run,text:JSON.stringify({keep:[],add:[{sources:[source[0]]}]})};
      }
      const refs=parts.自己的笔记?.引用原文??[];
      if(refs.length){
        const n=refs[0][0];
        const result=await invoke('read_history',{from:n,to:n});
        assert(result.ok);
        assert.equal(result.rows[0][3],refs[0][3]);
        return {thread:run,text:'之前的原话是“'+result.rows[0][3]+'”'};
      }
      return {thread:run,text:'嗯。'};
    },
    async release(thread){released.push(thread);},
    async close(){}
  };
  const host=new Journey({model,mode:'prepared'});
  try{
    await say(host,'蓝色文件夹放在副驾座椅下面了。');
    await say(host,'外面下雨了。');
    assert.equal(inputs[0].thread,inputs[1].thread);
    const draft=await host.service({idle:true});
    assert.equal(draft.op,'side');
    assert.equal(draft.revision,1);
    host.invalidate('test rollover');
    await say(host,'刚才我说放哪儿来着？');
    assert.equal(inputs.length,4);
    assert.notEqual(inputs[1].thread,inputs[3].thread);
    assert(released.includes(inputs[0].thread)&&released.includes(inputs[2].thread));
    const [row]=inputs[3].parts.自己的笔记.引用原文;
    assert(row[3].includes('蓝色文件夹'));
    return inputs;
  }finally{await host.close();}
}
if(require.main===module)inspect().then(rows=>console.log(JSON.stringify(rows,null,2)))
  .catch(error=>{console.error(error);process.exitCode=1;});
module.exports={inspect};
