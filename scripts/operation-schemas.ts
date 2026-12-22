import {cliOutputs} from '../plugins/interfaces/cli/contracts.ts';
import * as workspace from '../plugins/workspace/contracts.ts';
import * as diagnosis from '../plugins/diagnosis/contracts.ts';
import * as evaluation from '../plugins/evaluation/contracts.ts';
import * as improvement from '../plugins/improvement/contracts.ts';
import * as host from '../packages/wombat/contracts.ts';
import * as runtime from '../packages/runtime/contracts.ts';

export const owners = {workspace, diagnosis, evaluation, improvement, host, runtime};
const modules = Object.values(owners);
const workspaceActions = modules.flatMap(module=>module.actions as object[]);
const definitions:Record<string,object>={};
const results:string[]=[];
for(const owner of modules) {
  for (const [name,definition] of Object.entries(owner.definitions)) {
    if(Object.hasOwn(definitions,name)) throw new Error('Duplicate contract: '+name);
    definitions[name]=definition;
  }
  for(const name of owner.results) {
    if(!Object.hasOwn(owner.definitions,name)) throw new Error('Foreign result: '+name);
    results.push(name);
  }
}
export const contracts = {
  ...cliOutputs,
  command: { oneOf: workspaceActions },
  result: {
    $schema: 'http://json-schema.org/draft-07/schema#',
    oneOf:results.map(name=>({$ref:'#/definitions/'+name})),
    definitions,
  },
};
