import {exact,note} from '@wombat/runtime';


// Decode the method's decision before requesting any archived revision.
// The core independently verifies each parent against the authorized view.
export const composition=(value:unknown)=>{
  if (!exact(value,['action','parents','reason','proposal']) || !note(value.reason) ||
      !Array.isArray(value.parents) || !value.parents.every(note)) return;
  const {action,reason,parents,proposal}=value;
  if (action==='keep') {
    if (parents.length || proposal!==null) return;
  } else if (action==='adopt') {
    if (parents.length!==1 || proposal!==null) return;
  } else if (action!=='merge' || parents.length<2 || !proposal) return;
  return {action,reason,parents,proposal};
};
