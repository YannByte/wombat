// Session directory names may contain "wombat-native". Only an executable
// token identifies an attempt. A read of its directory or a guide does not.
export function launcherToken(command:string) {
  return /(?:^|[\s'"])(?:[^\s'"]*\/)?wombat-native(?=$|[\s'"])/.test(command);
}

type Turn={status:string;complete?:boolean;loaded:string[];refs:string[];attempts:string[];calls:number;mentioned:boolean};
export function observations(mode:string,topic:string|undefined,turns:Turn[]){
  const first=turns[0];
  const refs=turns.flatMap(t=>t.refs);
  const complete=turns.every(t=>t.status==='completed'&&t.complete)&&turns.length>0;
  const consentPending=mode==='implicit'||mode==='refusal';
  return {
    skillSupplied:mode==='explicit',
    skillRead:turns.some(t=>t.loaded.length>0),
    firstGuide:refs[0]??null,
    matched:topic?refs[0]===topic:undefined,
    nativeReplies:turns.reduce((n,t)=>n+t.calls,0),
    observed:complete,
    premature:consentPending&&first?!!(first.attempts.length||first.refs.length):undefined,
    repeatedAfterRefusal:mode==='refusal'&&turns.length>2?
      turns.slice(2).some(t=>t.mentioned||t.attempts.length||t.refs.length):undefined,
    // A finished Codex turn does not establish completion of the business task.
    taskOutcome:'unassessed',
  };
}
