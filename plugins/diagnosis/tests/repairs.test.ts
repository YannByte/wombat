import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {supportsRepair} from '../src/services/repair.js';
import type {RecordStore} from '@wombat/runtime';
import type {CheckResult} from '@wombat/protocol/contracts';
import type {DiagnosisStorage} from '../src/storage.js';
import {checkFindings,readCheck,saveCheck} from '../src/services/records.js';

test('repair registration only adds a link to the exact immutable check and revision',()=>{
  const project='/project',checkId=randomUUID(),findingId='b'.repeat(64);
  const changeId='a'.repeat(12)+'_'+randomUUID(), revision='c'.repeat(64);
  const rows=new Map<string,{value:unknown;version:number}>();
  const db:RecordStore={
    ids:kind=>[...rows.keys()].filter(key=>key.startsWith(kind)).map(key=>key.slice(kind.length)),
    read:(kind,id)=>rows.get(kind+id),
    save(kind,id,value,expected) {
      assert.equal(expected,0);
      assert.ok(!rows.has(kind+id));
      rows.set(kind+id,{value,version:1});
      return 1;
    },
  };
  const denied=():never=>assert.fail('unexpected workspace access');
  const storage:DiagnosisStorage=Object.assign(
    <T>(_ws:Parameters<DiagnosisStorage>[0],fn:(db:RecordStore)=>T)=>fn(db),
    {files:{open:()=>({project,workspaceId:'fixture',root:'/data'}),publishCheck:()=>{},
      projectRoot:denied,assertDataOutside:denied,workspaceRecordId:denied,locate:denied,lock:denied},
    leases:{live:denied,acquire:denied,release:denied}});
  const result:CheckResult={kind:'check',outputVersion:2,project,cwd:project,checkId,
    assemblySha256:revision,factsSha256:revision,configurationAgents:['codex'],agentVersions:{},capabilities:[],
    coverage:{skillRoots:[],documents:[],readFiles:[],excluded:[],limits:[]},truncated:false,findings:[{id:findingId,agent:'codex',cwd:project,subject:'file',rule:'workflow.entry',
      revision:'2',scope:'workspace',effect:'defect',maturity:'static',severity:'error',message:'Missing script',
      status:'issue',repairable:true,evidence:[]}]};
  saveCheck(storage,{action:'check',project},result);
  const before=structuredClone(result);
  const candidate={changeId,revision},recheckId=randomUUID();
  const recheck:CheckResult={...result,candidate,previousCheckId:checkId,checkId:recheckId,
    findings:[{...result.findings[0],status:'passed',repairable:undefined}]};
  saveCheck(storage,{action:'check',project,candidate},recheck);
  assert.deepEqual(readCheck(storage,project,checkId).result,before);
  assert.ok(!('changeId' in checkFindings(storage,{action:'check_findings',project,checkId}).findings[0]));
  const proof={project,checkId,findingId,candidate,recheckId};
  assert.ok(supportsRepair(storage,proof));
  assert.ok(!supportsRepair(storage,{...proof,candidate:{changeId,revision:'f'.repeat(64)}}));
  assert.equal(rows.size,2);
});
