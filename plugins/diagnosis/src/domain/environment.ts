import type {CheckResult,DiagnosisEnvironment} from '../contracts.js';

type Example=DiagnosisEnvironment['examples'][number];
const kinds:Example['kind'][]=['instruction','skill','hook','configuration','memory','tool','agent','extension'];

// The Workspace ID includes the provider and host. A shared file can describe
// different assets. Edges and repeated mentions cannot increase the totals.
export function environmentSummary(result:CheckResult,reportPath:string,omitted:boolean):DiagnosisEnvironment|undefined{
  const {project,cwd,configurationAgents,agentVersions,harnesses,coverage,truncated}=result;
  if(!harnesses?.length)return;
  const ids=new Set<string>();
  const counts=new Map<Example['kind'],number>();
  const sources=new Map<string,Example>();
  const extras:Example[]=[];
  const gaps=new Set<string>();
  for(const {agent,assets,gaps:missing} of harnesses){
    for(const reason of missing)gaps.add(reason);
    for(const {id,kind,layer,name,path,activation,availability,fingerprint} of assets){
      if(ids.has(id))continue;
      ids.add(id);
      counts.set(kind,(counts.get(kind)??0)+1);
      const key=agent+'/'+kind;
      const previous=sources.get(key);
      // Prefer an applicable, locatable source. Never shorten a path or digest.
      const source={agent,id,kind,layer,name,path,activation,availability,fingerprint};
      if(Buffer.byteLength(JSON.stringify(source))>2048)continue;
      if(previous?.path&&(previous.availability==='expected'||!path||availability!=='expected')){
        if(extras.length<8)extras.push(source);
      }else{
        if(previous&&extras.length<8)extras.push(previous);
        sources.set(key,source);
      }
    }
  }
  if(!coverage)gaps.add('COVERAGE_UNKNOWN');
  for(const reason of coverage?.limits??[])gaps.add(reason);
  if(coverage?.skillRoots.some(r=>r.status==='unconfirmed'||r.status==='partial'))gaps.add('SKILL_SCOPE_PARTIAL');
  if(configurationAgents.some(agent=>!harnesses.some(h=>h.agent===agent)))gaps.add('COVERAGE_UNKNOWN');
  const summary:DiagnosisEnvironment={project,cwd,configurationAgents,agentVersions,assets:ids.size,
    counts:kinds.flatMap(kind=>counts.has(kind)?[{kind,count:counts.get(kind)!}]:[]),
    examples:[],gaps:[],excluded:coverage?.excluded.length??0,truncated,omitted,reportPath};
  // Leave most of the original 16 KiB envelope for findings and coverage.
  let bytes=0;
  for(const reason of gaps){
    const size=Buffer.byteLength(JSON.stringify(reason))+1;
    if(bytes+size>768||summary.gaps.length>=7){summary.gaps.push('MORE_GAPS');break;}
    summary.gaps.push(reason);
    bytes+=size;
  }
  const representatives=kinds.flatMap(kind=>configurationAgents.flatMap(agent=>sources.get(agent+'/'+kind)??[]));
  for(const item of [...representatives,...extras]){
    const size=Buffer.byteLength(JSON.stringify(item))+1;
    if(bytes+size>3072||summary.examples.length===8)continue;
    summary.examples.push(item);
    bytes+=size;
  }
  summary.examples.sort((a,b)=>kinds.indexOf(a.kind)-kinds.indexOf(b.kind)||a.agent.localeCompare(b.agent)||
    (a.path??a.name).localeCompare(b.path??b.name));
  return summary;
}
