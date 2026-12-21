import {digest,type SessionTurn} from '@wombat/runtime';

type Commands=SessionTurn['commands'];
type Details=NonNullable<SessionTurn['details']>['commands'];

// Only unwrap a single literal argument. Never evaluate expansions or command output.
function script(text:string) {
  const match=/^(?:\/(?:[\w.-]+\/)*)?(?:bash|sh|zsh) -l?c (.+)$/s.exec(text);
  if (!match) return text;
  const arg=match[1];
  if (/^'[^']*'(?:\\''[^']*')*$/.test(arg)) return arg.slice(1,-1).replaceAll("'\\''","'");
  if (/^"[^"$\\\x60]*"$/.test(arg)) return arg.slice(1,-1);
}

// A shell reports one exit code. Only a successful final AND-list proves
// every member succeeded. Earlier lists, pipelines and alternatives lack that proof.
function parts(text:string,exitCode?:number) {
  const list:string[]=[];
  let start=0,last=0,quote='',ambiguous=false;
  for (let i=0;i<text.length;i++) {
    const c=text[i];
    if (c==='\\' && quote!=="'") { if (++i>=text.length) return; continue; }
    if (quote) { if (c===quote) quote=''; continue; }
    if (c==="'" || c==='"') {quote=c;continue;}
    if ('(){}#\x60'.includes(c)||text.startsWith('<<',i)) return;
    if (!'&|;\n'.includes(c)) continue;
    const op=text[i+1]===c && (c==='&'||c==='|')?c+c:c;
    if (op==='&') return;
    const cmd=text.slice(start,i).trim();
    if (!cmd || list.length>=64) return;
    list.push(cmd);
    if (op===';'||op==='\n') {last=list.length;ambiguous=false;}
    if (c==='|') ambiguous=true;
    i+=op.length-1;
    start=i+1;
  }
  if (quote || !text.slice(start).trim()) return;
  list.push(text.slice(start).trim());
  if (list.some(cmd=>!/^[-\w./]+(?:\s|$)/.test(cmd) ||
      /^(?:if|then|else|elif|fi|for|while|until|case|esac|do|done|function|exit|return|exec|break|continue|eval|trap|source|\.|set|time)(?:\s|$)/.test(cmd))) return;
  return list.map((command,index)=>({command,exitCode:index>=last && !ambiguous &&
    (exitCode===0 || list.length===last+1)?exitCode:undefined}));
}

export function commandEvidence(commands:Commands,details:Details=[]):Commands {
  const raw=new Map(details.map(item=>[item.itemId,item.command]));
  const result=[...commands];
  for (const event of commands) {
    if (event.phase!=='finished') continue;
    const original=raw.get(event.itemId);
    if (!original || original.length>8192) continue;
    const text=original.trim();
    const body=script(text)?.trim();
    if (!body) continue;
    const whole=digest(body);
    if (event.commandSha256!==whole && event.commandSha256!==digest(text) && event.commandSha256!==digest(original)) continue;
    if (whole!==event.commandSha256) result.push({...event,commandSha256:whole});
    for (const part of parts(body,event.exitCode)??[]) {
      if (part.command!==body) result.push({...event,commandSha256:digest(part.command),exitCode:part.exitCode});
    }
  }
  return result;
}
