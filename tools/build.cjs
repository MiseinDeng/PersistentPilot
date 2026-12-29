(()=>{
  'use strict';
  const path=require('node:path'),fs=require('node:fs');
  const root=path.resolve(__dirname,'..'),asset=file=>fs.readFileSync(path.join(root,file),'utf8');
  const output=path.join(root,'cabin.html');
  const mark='data:image/svg+xml;base64,'+Buffer.from(asset('assets/mark.svg')).toString('base64');
  const html=asset('index.html').replaceAll('assets/mark.svg',mark)
    .replace(/<link rel="stylesheet" href="(ui\/[\w-]+\.css)">/g,(_,file)=>`<style>\n/* ${file} */\n${asset(file)}\n</style>`)
    .replace(/<script src="((?:sim|ui)\/[\w-]+\.js)"><\/script>/g,(_,file)=>{
      const js=asset(file);
      if(/<\/script/i.test(js))throw new Error('Embedded script contains HTML closing tag: '+file);
      return `<script>\n/* ${file} */\n${js}\n</script>`;
    });
  if(/<(?:script|img|link).*?(?:src|href)="(?!data:)/i.test(html))throw new Error('The bundle contains an external resource');
  if(process.argv.includes('--check')){
    if(!fs.existsSync(output)||asset('cabin.html')!==html)throw new Error('Run node tools/build.cjs to refresh the standalone HTML.');
    console.log('Standalone bundle matches source.');
  }else{
    fs.writeFileSync(output,html);console.log('Built',output,Buffer.byteLength(html),'bytes');
  }
})();
