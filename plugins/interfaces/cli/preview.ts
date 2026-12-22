import {parseArgs} from 'node:util';
import {example,scenarios} from './tests/examples.js';
import {inLanguage} from './src/copy/index.js';
import {renderDiagnosis} from './src/render/diagnose.js';

const {positionals,values}=parseArgs({args:process.argv.slice(2).filter(value=>value!=='--'),allowPositionals:true,
  options:{lang:{type:'string'},scenario:{type:'string'}}});
const selected=scenarios.filter(name=>values.scenario===undefined||values.scenario===name);
const lang=values.lang??'zh';
if(positionals.length!==1||positionals[0]!=='diagnose'||!selected.length||lang!=='zh'&&lang!=='en'){
  console.error('copy:preview diagnose [--lang zh|en] [--scenario '+scenarios.join('|')+']');
  process.exitCode=1;
}else for(const name of selected){
  console.log('['+name+']');
  console.log(inLanguage(lang,()=>renderDiagnosis(example(name),false,process.cwd())));
}
