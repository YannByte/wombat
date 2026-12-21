import {defineComponent} from 'cordis';
import type {Storage} from './records.js';
import {handoff} from './handoff.js';
export {localStorage} from './records.js';

export const handoffPlugin=defineComponent({
  name:'storage.local.handoff',revision:3,
  apply(ctx) { ctx.provide('handoffFiles',{handoff}); },
});

export function storagePlugin<K extends keyof Storage>(owner:K,storage:Storage) {
  return defineComponent({
    name:'storage.local.'+owner, revision:owner==='workspace'?4:3,
    apply(ctx) { ctx.provide(owner+'Storage',storage[owner]); },
  });
}
