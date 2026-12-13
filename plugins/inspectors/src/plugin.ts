import {instructions} from './instructions.js';
import {skills} from './skills.js';
import {hooks} from './hooks.js';
import {permissions} from './permissions.js';
import {defineComponent} from 'cordis';
import type {Inspector} from '@wombat/inspection';

export const ruleGroups={instructions,skills,hooks,permissions};

export const inspectors=Object.entries(ruleGroups).map(([key,group])=>{
  const name=`inspector.${key}` as const;
  const rules=Object.freeze(group.rules.map(rule=>Object.freeze({...rule})));
  return defineComponent({
    name, rules, revision:7,
    configuration:Object.fromEntries(rules.map(rule=>[rule.id,rule.revision])),
    apply(ctx) {
      ctx.provide(name,Object.freeze({rules} satisfies Inspector));
    },
  });
});
