export {CoreError} from './errors.js';
export type {AgentId,RunState,RoleAttempt} from './generated/result.js';

// JSON.parse checks the grammar but silently keeps the last value of a
// repeated key. Check the original object scopes before using any reply.
export function parseReply(text:string):{value:unknown}|{error:'INVALID_JSON'|'DUPLICATE_JSON_KEY'}{
  let value:unknown;
  try{value=JSON.parse(text);}catch{return {error:'INVALID_JSON'};}
  const scopes:Set<string>[]=[];
  // Consume whole strings, including escaped quotes. Only keys precede a
  // colon, and arrays do not introduce their own key scope.
  for(const [token,quoted,colon] of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}]/g)){
    if(token==='{')scopes.push(new Set());
    else if(token==='}')scopes.pop();
    else if(colon){
      const key:string=JSON.parse(quoted);
      const keys=scopes.at(-1)!;
      if(keys.has(key))return {error:'DUPLICATE_JSON_KEY'};
      keys.add(key);
    }
  }
  return {value};
}
