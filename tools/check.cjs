'use strict';
// One entry point to check a fresh unpacked release. Live model runners are never selected.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const args=process.argv.slice(2);
const verbose=args.includes('--verbose');
if(args.includes('--help')){
  console.log('node tools/check.cjs [--all] [--verbose]\n--all adds local Python checks. No external snapshots, login or API calls.');
  process.exit(0);
}
assert(args.every(k=>['--all','--verbose'].includes(k)),'Unknown option. Use --help.');
assert(Number(process.versions.node.split('.')[0])>=24,'Node.js 24 or newer required.');
function execute(cmd,argv,label){
  const r=spawnSync(cmd,argv,{cwd:root,encoding:'utf8',windowsHide:true,stdio:['ignore','pipe','pipe'],
    env:{...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1'},maxBuffer:24*1024*1024});
  if(r.error||r.status!==0){
    process.stderr.write((r.stdout??'')+(r.stderr??''));
    throw r.error??Error(label+' failed ('+(r.signal??r.status)+')');
  }
  if(verbose)process.stdout.write(r.stdout+r.stderr);
  const tests=label==='unit tests'?r.stdout.match(/(?:pass|passed) (\d+)/)?.[1]:null;
  console.log('PASS',label,tests?'('+tests+')':'');
}
function node(argv,label=argv.join(' ')){
  execute(process.execPath,argv,label);
}
function offline(argv){
  // Only grant read access to this repository. No child process or filesystem writes in evidence replays.
  node(['--permission','--allow-fs-read='+root,...argv],argv.join(' '));
}
function checkLinks(){
  let count=0;
  const bad=[];
  function walk(dir){
    for(const item of fs.readdirSync(dir,{withFileTypes:true})){
      if(item.name.startsWith('.')||['node_modules','__pycache__'].includes(item.name))continue;
      const file=path.join(dir,item.name);
      if(item.isDirectory()){walk(file);continue;}
      if(!item.name.endsWith('.md'))continue;
      const body=fs.readFileSync(file,'utf8');
      for(const [,href] of body.matchAll(/!?\[[^\]\n]*\]\(([^)\s]+)\)/g)){
        if(/^(?:https?:|#)/.test(href))continue;
        const dest=path.resolve(dir,decodeURIComponent(href.split('#')[0]));
        const relative=path.relative(root,dest);
        let parent=root;
        if(relative.startsWith('..')||path.isAbsolute(relative)||!relative.split(path.sep).filter(Boolean).every(name=>{
          if(!fs.readdirSync(parent).includes(name))return false;
          parent=path.join(parent,name);
          return true;
        }))bad.push(path.relative(root,file)+' -> '+href);
        count++;
      }
    }
  }
  walk(root);
  assert.deepEqual(bad,[],'Unresolved local links\n'+bad.join('\n'));
  console.log('PASS',count,'local documentation links');
}
const tests=fs.readdirSync(path.join(root,'tests')).filter(n=>n.endsWith('.test.cjs')).sort().map(n=>'tests/'+n);
assert(tests.length>0);
node(['--test',...tests],'unit tests');
offline(['tools/build.cjs','--check']);
offline(['tools/probe.cjs','13','A']);
offline(['examples/inspect.cjs']);
offline(['research/archive/read.cjs','--verify']);
offline(['research/notes/trace.cjs']);
const experiments=['early','endurance','interrupt','handoff','windows','rewrite','pending','continuity','firstpage',
  'paired','posterior','judgement','compaction','lookup','aside','buffer','awareness','prefix','rubric','correction',
  'carry','address','bridge','echo','retrieval','duty','audience','opening','encounter','calendar'];
for(const name of experiments)offline(['research/'+name+'/replay.cjs']);
offline(['research/qwen/compare.mjs','--help']);
checkLinks();
if(args.includes('--all')){
  const python=process.env.PYTHON||(process.platform==='win32'?'python':'python3');
  for(const cmd of [['capacity/replay.py'],['capacity/recount.py','--self-test'],['retention/replay.py'],
    ['awareness/recount.py','--help'],['encounter/recount.py','--help']]){
    const argv=['-B','research/'+cmd[0],...cmd.slice(1)];
    execute(python,argv,argv.join(' '));
  }
}
console.log('Verified',experiments.length,'offline replays. Original model generations and external dataset recounts are separate.');
