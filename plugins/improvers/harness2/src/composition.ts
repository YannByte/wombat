import {exact,note} from '@wombat/runtime';

function decisionLine(value:unknown):value is string {
  if (!note(value)) return false;
  const [action,edit,evidence]=value.split('->').map(part=>part.trim());
  return ['kept','revised','dropped'].includes(action) && !!edit && !!evidence;
}

// The core independently verifies each parent against the authorized view.
export function composition(value:unknown,aggregate:boolean,reject:(message:string)=>undefined) {
  const keys=['action','parents','reason','proposal'];
  if (aggregate) keys.push('notes');
  if (!exact(value,keys) || !note(value.reason) || !Array.isArray(value.parents) || !value.parents.every(note))
    return reject('Return exactly '+keys.join(', ')+' with a single-line reason and an array of parent labels.');
  const {action,reason,parents,proposal}=value;
  const notes=aggregate?value.notes:undefined;
  if (aggregate && (!Array.isArray(notes) || !notes.length || notes.length>64 || !notes.every(decisionLine)))
    return reject('Give one line per decision in notes: kept|revised|dropped -> edit -> trajectory evidence.');
  if (action==='keep') {
    if (parents.length || proposal!==null) return reject('Keep requires no parents and a null proposal.');
  } else if (action==='adopt') {
    if (parents.length!==1 || proposal!==null) return reject('Adopt requires exactly one parent and a null proposal.');
  } else if (action!=='merge' || parents.length<2 || !proposal)
    return reject('Choose keep, adopt or merge. Merge requires at least two parents and a new proposal.');
  return {action,reason,parents,proposal,...(Array.isArray(notes)?{notes}:{})};
}
