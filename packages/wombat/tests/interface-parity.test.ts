import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import {readFileSync} from 'node:fs';
import {routes,diagnosisCommands} from '@wombat/interface-cli';
import {mount,runRequest,validateCatalog,type Operation} from '@wombat/runtime';
import {nativePlugin} from '@wombat/interface-native';
import {contracts} from '../../../scripts/operation-schemas.ts';
import {registeredOperations} from '../src/composition/harness.js';
import {bindNative,nativeRoutes} from '../src/composition/native-host.js';

const schemas=contracts.command.oneOf as Parameters<typeof bindNative>[1];
const inputs=(action:string)=>schemas.filter(s=>s.properties.action.const===action);
const bound=()=>bindNative(new AbortController().signal,schemas).operations;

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

function check(cli:Set<string>,host:ReturnType<typeof bound>){
  const mapped=nativeRoutes(registeredOperations);
  const published=new Set(registeredOperations.flatMap(op=>typeof op.exposure==='string'?[op.input]:[]));
  assert.deepEqual(new Set(schemas.map(s=>s.properties.action.const)),new Set(registeredOperations.map(op=>op.input)));
  for(const key of published)assert(cli.has(key),'CLI missing '+key);
  assert.deepEqual(new Set(Object.values(mapped).map(([action])=>action)),published);
  for(const [name,[action,authorization]] of Object.entries(mapped)){
    const route=host.get(name);
    assert(route,'Native missing '+name);
    assert.equal(route.authorization,authorization,name);
    const owner=registeredOperations.find(op=>op.input===action)!;
    if(owner.exposure==='confirm')assert.equal(authorization,owner.name,name);
    for(const input of route.inputs){
      assert(!Object.hasOwn(input.properties,'action'),name);
      for(const key of input.required)assert(Object.hasOwn(input.properties,key),name+' requires missing '+key);
    }
    const experiment=['evaluation run','evaluation resume','evaluation rerun','suite run','suite resume',
      'skill evaluate','exploration start','exploration resume','exploration submit',
      'diagnosis analyze','case draft','improvement suggest','reflection create'].includes(name);
    const grant={authorizeAgentCli:{const:'agent-cli'},authorizeTransfer:{const:'experiment.materials'}};
    if(experiment)for(const input of route.inputs){
      for(const [key,value] of Object.entries(grant)){
        assert(input.required.includes(key),name+' missing '+key);
        assert.deepEqual(input.properties[key],value,name);
      }
    }
    if(owner.exposure==='scoped')continue;
    assert.deepEqual(route.inputs,inputs(action).map(({properties:{action:_,...properties},required})=>({
      properties:experiment||action==='evaluation_rescore'?{...properties,...grant}:properties,
      required:[...required.filter(k=>k!=='project'&&k!=='action'),...experiment?Object.keys(grant):[]]
    })),name);
  }

  // A switch in executor may split a contract. Check each input variant independently.
  for(const {input:action,exposure} of registeredOperations){
    if(typeof exposure==='object'){
      const target=inputs(exposure.via);
      for(const branch of inputs(action))assert(target.some(s=>Object.keys(branch.properties)
        .every(k=>Object.hasOwn(s.properties,k))),action+' cannot be covered by '+exposure.via);
      continue;
    }
    if(exposure!=='scoped')continue;
    const paths=Object.entries(mapped).filter(([, [key]])=>key===action).flatMap(([key])=>host.get(key)!.inputs);
    for(const branch of inputs(action)){
      const fields=Object.keys(branch.properties).filter(k=>!['action','role','result','handoffId','handoff'].includes(k));
      if(fields.includes('proposal')){
        const envelope=branch.properties.proposal as {properties:object};
        fields.splice(fields.indexOf('proposal'),1,...Object.keys(envelope.properties).filter(k=>k!=='improverSource'));
      }
      // A supplied suggestion and independent generation use different reflection routes.
      const variants=action==='reflection'?[fields.filter(k=>k!=='suggestion'),fields.filter(k=>!k.startsWith('reflector'))]:[fields];
      for(const variant of variants)assert(paths.some(p=>variant.every(k=>Object.hasOwn(p.properties,k))),
        'Missing input branch '+action+' '+variant.join(','));
    }
  }
}

test('all business operations have a CLI path and a Native schema with the declared authority',()=>{
  check(cliActions(),bound());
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

test('the public Native protocol advertises the bound contracts and rejects unauthorized calls',async()=>{
  await runRequest(undefined,async ctx=>{
    await mount(ctx,[nativePlugin]);
    const host=bindNative(ctx.requestSignal,schemas);
    const query=async(...args:string[])=>JSON.parse((await ctx.nativeFrontend(args,(async function*(){yield Buffer.from('{}');})(),host)).json);
    const visible=(await query('capabilities')).data.operations;
    assert.deepEqual(new Set(visible.map((r:{name:string})=>r.name)),
      new Set([...host.operations.keys()].filter(name=>!host.unavailable?.has(name))));
    for(const name of ['trial start','trial next','evaluation run','evaluation resume','evaluation rerun',
      'suite run','suite resume','skill evaluate','exploration start','exploration submit','exploration resume']){
      assert(visible.some((op:{name:string})=>op.name===name),name);
      for(const schema of host.operations.get(name)!.inputs){
        assert(schema.required.includes('authorizeAgentCli')&&schema.required.includes('authorizeTransfer'),name);
      }
    }
    assert(!host.operations.has('trial collect'));
    for(const [name,{inputs,authorization}] of host.operations){
      const args=name.split(' ');
      const help=(await query(...args,'--help')).data;
      assert.equal(help.authorization,authorization,name);
      assert.deepEqual(help.oneOf,inputs.map(({properties,required})=>({
        type:'object',additionalProperties:false,
        properties:{...properties,...authorization?{authorize:{const:authorization}}:{}},
        required:[...required,...authorization?['authorize']:[]]
      })),name);
      if(authorization)assert.equal((await query(...args,'--stdin')).error.code,'AUTHORIZATION_REQUIRED',name);
    }
  });
});

test('a missing route, weakened grant, undeclared operation or invalid projection fails the check',()=>{
  const cli=cliActions();
  cli.delete('lesson_suspend');
  assert.throws(()=>check(cli,bound()),/CLI missing lesson_suspend/);
  const native=bound();
  native.delete('evaluation rescore');
  assert.throws(()=>check(cliActions(),native),/Native missing evaluation rescore/);
  const modified=bound();
  delete modified.get('change apply')!.authorization;
  assert.throws(()=>check(cliActions(),modified),/change apply/);
  const weak=bound();
  weak.get('skill evaluate')!.inputs[0].required.pop();
  assert.throws(()=>check(cliActions(),weak),/skill evaluate missing authorizeTransfer/);
  const incomplete=bound();
  delete incomplete.get('case update')!.inputs[0].properties.tags;
  assert.throws(()=>check(cliActions(),incomplete),/case update/);
  const branch=bound();
  branch.get('exploration plan')!.inputs.pop();
  assert.throws(()=>check(cliActions(),branch),/Missing input branch improvement_plan/);
  const op=registeredOperations.find(o=>o.input==='change_apply')!;
  for(const exposure of [undefined,'direct',{via:'missing',reason:'test'}])
    assert.throws(()=>validateCatalog({change_apply:{...op,exposure} as Operation}),/operation/);
  const read=registeredOperations.find(o=>o.input==='change_review')!;
  assert.throws(()=>validateCatalog({change_review:read,change_apply:{...op,
    exposure:{via:'change_review',reason:'Missing write'}}}),/projection/);
  assert.throws(()=>nativeRoutes([...registeredOperations,{...op,input:'new_task',exposure:'scoped'}]),/new_task/);
});

test('scoped operations separate history, independent sessions, current replies and read-only projections',()=>{
  const host=bound();
  const diagnosisFields=diagnosisCommands.diagnose[2].split(' ').map(key=>key==='sessions'?'maxSessions':key);
  assert.deepEqual(new Set(['action','project',...diagnosisFields]),new Set(inputs('diagnose').flatMap(i=>Object.keys(i.properties))));
  for(const name of ['change reselect','lesson confirm','lesson suspend','lesson holdout','case update','case refresh','case archive'])
    assert.equal(host.get(name)!.authorization,name.replace(' ','.'),name);
  const keys=(name:string)=>new Set(host.get(name)!.inputs.flatMap(s=>Object.keys(s.properties)));
  for(const [name,grant] of Object.entries({'task import':'history.read','diagnosis history':'history.read',
    'diagnosis analyze':'diagnosis.analyze','improvement suggest':'improvement.suggest',
    'reflection create':'reflection.create','exploration submit':'exploration.run'}))
    assert.equal(host.get(name)!.authorization,grant,name);
  assert(!keys('task resolve').has('sourceRef'));
  assert(!keys('diagnosis collect').has('history'));
  assert(!keys('diagnosis history').has('model'));
  assert(host.get('diagnosis analyze')!.inputs.every(i=>i.required.includes('authorizeHistory')&&i.required.includes('model')));
  for(const key of ['taskId','paths','options','issue','findings','source'])assert(keys('improvement prepare').has(key),key);
  for(const key of ['maxSessions','timeoutMs','improverSource','improverModel'])assert(!keys('improvement prepare').has(key),key);
  for(const key of ['diagnosis preview','evaluation preview','suite preview','suite results','suite diff','report show'])
    assert(host.has(key),key);
  for(const name of ['diagnosis','evaluation','improvement','reflection']){
    assert(keys(name+' submit').has('reply'));
    assert(!keys(name+' prepare').has('reply'));
  }
  assert(host.get('reflection record')!.inputs.every(s=>s.required.includes('suggestion')));
  const staticKeys=Object.keys(inputs('check')[0].properties).filter(k=>k!=='action');
  assert.deepEqual(keys('diagnosis collect'),new Set(staticKeys));
  for(const name of ['diagnosis analyze','diagnosis history']){
    for(const source of ['history','sourceRefs'])assert(host.get(name)!.inputs.some(i=>i.required.includes(source)),name+' '+source);
  }
});
