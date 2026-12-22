import path from 'node:path';
import {equivalentName,type Source,type CommandFact} from '@wombat/workspace';
import type {Subject} from '../domain/rule.js';

const plausible = (name: string) => /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]*$/.test(name);
export function commandSubject(file:Source,fact:CommandFact,
    rule:'workflow.entry'|'hook.target',guards:Source[]=[]):Subject {
  const {identity,state,evidence,detail:message,target}=fact;
  const subject:Subject={rule,identity,state,evidence,message};
  if (target || fact.makeTarget) {
    subject.observation={target:target?.kind??'make',name:(target?.name??fact.makeTarget)?.slice(0,400)};
  }
  if (state!=='missing'||!target) return subject;
  const {source,name,offset:start}=target;
  const end=start+name.length;
  if (start<0 || file.text?.slice(start,end)!==name) return subject;
  if (target.kind==='package') {
    const choices=target.scripts.filter(key=>plausible(key)&&equivalentName(name,key));
    if (rule==='workflow.entry' && choices.length===1)
      subject.edit={file,start,end,replacement:choices[0],guards:[source,...guards]};
  } else if (plausible(name.replace(/^\.\//,''))) {
    const [candidate]=target.alternatives??[];
    if (target.alternatives?.length===1 && candidate?.fingerprint && plausible(path.basename(candidate.source)))
      subject.edit={file,start,end,replacement:name.slice(0,name.lastIndexOf('/')+1)+path.basename(candidate.source),
        guards:[candidate,...guards],alternative:{missing:source.source,replacement:candidate.source}};
  }
  return subject;
}
