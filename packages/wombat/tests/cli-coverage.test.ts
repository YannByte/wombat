import {taskRoute,taskValues} from '../../../plugins/interfaces/cli/src/commands/routes.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {routes,diagnosisCommands} from '@wombat/interface-cli';
import {validateCatalog,type Operation} from '@wombat/runtime';
import {contracts} from '../../../scripts/operation-schemas.ts';
import {registeredOperations} from '../src/composition/harness.js';
const schemas=contracts.command.oneOf as {properties:{action:{const:string}};required:string[]}[];
const inputs=(action:string)=>schemas.filter(s=>s.properties.action.const===action);

// The task CLI also constructs requests from positional arguments outside its flag table.
function cliActions(){
  const set=new Set<string>(Object.values(routes).map(r=>r.action));
  for(const [action] of Object.values(diagnosisCommands))set.add(action);
  for(const file of ['entry','catalog','results','diagnose-cli']){
    const path=new URL('../../../plugins/interfaces/cli/src/commands/'+file+'.ts',import.meta.url);
    const source=ts.createSourceFile(path.pathname,readFileSync(path,'utf8'),ts.ScriptTarget.Latest);
    function visit(node:ts.Node){
      if(ts.isPropertyAssignment(node)&&ts.isIdentifier(node.name)&&node.name.text==='action'&&
        ts.isStringLiteral(node.initializer))set.add(node.initializer.text);
      if(ts.isBinaryExpression(node)&&node.operatorToken.kind===ts.SyntaxKind.EqualsToken&&
        ts.isPropertyAccessExpression(node.left)&&node.left.name.text==='action'&&ts.isStringLiteral(node.right))set.add(node.right.text);
      ts.forEachChild(node,visit);
    }
    visit(source);
  }
  return set;
}

function check(cli:Set<string>){
  const published=new Set(registeredOperations.flatMap(op=>typeof op.exposure==='string'?[op.input]:[]));
  assert.deepEqual(new Set(schemas.map(s=>s.properties.action.const)),new Set(registeredOperations.map(op=>op.input)));
  for(const key of published)assert(cli.has(key),'CLI missing '+key);
  for(const name of ['change_apply','change_undo','change_reselect']){
    assert.equal(registeredOperations.find(op=>op.input===name)?.exposure,'confirm');
  }
}
test('the single CLI covers the business catalog and argument contracts',()=>{
  check(cliActions());
  for(const {action,required,optional} of Object.values(routes)){
    for(const branch of inputs(action))for(const k of required)
      assert(branch.required.includes(k),action+' requires an unavailable field '+k);
    const keys=new Set(inputs(action).flatMap(s=>Object.keys(s.properties)));
    keys.delete('action');
    // Host-only envelopes are not valid interactive CLI arguments.
    if(action==='reflection')keys.delete('handoff');
    assert.deepEqual(new Set([...required,...optional]),keys,action);
  }
});

test('a missing route, weakened grant, undeclared operation or invalid projection fails the check',()=>{
  const cli=cliActions();
  cli.delete('lesson_suspend');
  assert.throws(()=>check(cli),/CLI missing lesson_suspend/);
  const op=registeredOperations.find(o=>o.input==='change_apply')!;
  for(const exposure of [undefined,'direct',{via:'missing',reason:'test'}])
    assert.throws(()=>validateCatalog({change_apply:{...op,exposure} as Operation}),/operation/);
  const read=registeredOperations.find(o=>o.input==='change_review')!;
  assert.throws(()=>validateCatalog({change_review:read,change_apply:{...op,
    exposure:{via:'change_review',reason:'Missing write'}}}),/projection/);
});

test('task help only advertises options understood by its route',()=>{
  for(const name of Object.keys(taskValues) as Array<keyof typeof taskValues>){
    const {usage,valued,booleans}=taskRoute(name);
    assert.ok(usage.length,name);
    const known=new Set([...valued,...booleans,'--json','--no-input']);
    for(const line of usage)for(const option of line.match(/--[a-z-]+/g)??[])
      assert.ok(known.has(option),name+' '+option);
  }
});
