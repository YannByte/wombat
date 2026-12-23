export interface Shape {
  properties:Record<string,unknown>;
  required:string[];
}
type Body=Record<string,unknown>;
export interface NativeHost {
  version:string;
  unavailable?:ReadonlyMap<string,string>;
  operations:Map<string,{inputs:Shape[];authorization?:string;call:(input:Body)=>Promise<Body>}>;
  failure:(error:unknown)=>string;
}
const protocol=1;
const maxInput=1024*1024;
const maxOutput=4*maxInput;

function failure(code:string,recovery:string){
  return {exit:1,json:JSON.stringify({protocol,status:'blocked',error:{code,recovery}})};
}
function result(data:Body,status='completed'){
  const json=JSON.stringify({protocol,status,data});
  return Buffer.byteLength(json)>maxOutput?
    failure('OUTPUT_LIMIT','Inspect saved status or request a smaller page before continuing.'):
    {exit:0,json};
}
async function read(input:AsyncIterable<Uint8Array>){
  const chunks:Uint8Array[]=[];
  let bytes=0;
  for await(const chunk of input){
    bytes+=chunk.byteLength;
    if(bytes>maxInput)throw new RangeError();
    chunks.push(chunk);
  }
  const value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError();
  return value as Body;
}
export async function respond(args:string[],input:AsyncIterable<Uint8Array>,host:NativeHost){
  if(args.length===1&&['capabilities','--help'].includes(args[0])){
    return result({version:host.version,host:'codex',maxInput,maxOutput,
      unavailable:[...host.unavailable??[]].map(([name,code])=>({name,code})),
      operations:[...host.operations].filter(([name])=>!host.unavailable?.has(name)).map(([name,{authorization}])=>({name,authorization})),
      usage:'GROUP VERB [--help | --stdin]. Send a JSON object. Project defaults to cwd. Include authorize only after separate explicit approval.'});
  }
  const [group,verb,flag]=args;
  const name=group+' '+verb;
  const operation=host.operations.get(name);
  if(!operation||args.length>3||args.length<2||group.includes(' ')||verb.includes(' '))
    return failure('CAPABILITY_UNAVAILABLE','Check capabilities and stop unsupported work.');
  const {inputs,authorization}=operation;
  if(flag==='--help')return result({name,authorization,oneOf:inputs.map(({properties,required})=>({
    type:'object',additionalProperties:false,properties:{...properties,...authorization?{authorize:{const:authorization}}:{}},
    required:[...required,...authorization?['authorize']:[]]
  }))});
  const invalid=()=>failure('INVALID_ARGUMENT','Check '+name+' --help and submit one matching JSON object.');
  if(args.length===3&&flag!=='--stdin')return invalid();
  let body:Body={};
  try{if(flag)body=await read(input);}
  catch(e){return e instanceof RangeError?failure('INPUT_LIMIT','Reduce the input size.'):invalid();}
  if(authorization&&body.authorize!==authorization)
    return failure('AUTHORIZATION_REQUIRED','Obtain separate explicit authorization for '+authorization+' before submitting.');
  if(authorization)delete body.authorize;
  if(inputs.every(s=>s.required.includes('authorizeHistory'))&&body.authorizeHistory!=='history.read')
    return failure('AUTHORIZATION_REQUIRED','Obtain separate history permission before submitting.');
  if(inputs.every(s=>s.required.includes('authorizeAgentCli'))&&
      (body.authorizeAgentCli!=='agent-cli'||!body.authorizeTransfer))
    return failure('AUTHORIZATION_REQUIRED','Check --help. Obtain separate approval for Agent CLI execution and the selected materials.');
  const blocked=host.unavailable?.get(name);
  if(blocked)return failure(blocked,'The host policy does not allow this operation. Do not change permissions or switch programs.');
  if(!inputs.some(s=>s.required.every(k=>Object.hasOwn(body,k))&&Object.keys(body).every(k=>Object.hasOwn(s.properties,k))))
    return invalid();
  try{
    const data=await operation.call(body);
    const pending=data.handoff;
    if(pending&&(!isHandoff(pending)))return failure('INCOMPLETE_HANDOFF','Recover the saved task before continuing.');
    return result(data,pending?'awaiting_input':data.partial===true||data.gap?'partial':'completed');
  }catch(error){
    const code=host.failure(error);
    if(code==='AUTHORIZATION_REQUIRED')return failure(code,'Check --help. Obtain separate approval for Agent CLI execution and the selected materials.');
    if(['CODEX_UNAVAILABLE','AGENT_UNAVAILABLE','LOGIN_REQUIRED','ISOLATION_UNCONFIRMED'].includes(code))
      return failure(code,'Keep the draft. Check the target Agent CLI, login and isolation before repeating preview. Never substitute a host subagent.');
    if(code==='ENVIRONMENT_UNAVAILABLE')return failure(code,'Check the required tool and WOMBAT_TOOLS outside the project. Restore a supported executable and repeat preview.');
    if(code==='CHANGE_UNVERIFIED')return failure(code,'Check the revision dependencies and required comparisons. Preserve the files and inspect the missing evidence.');
    if(code==='CHANGE_CONFLICT')return failure(code,'Review the current revision and its linked evidence. Do not combine conflicting references.');
    return code==='INVALID_ARGUMENT'?invalid():failure(code,'Check the project, evidence and current revision or run status. Do not retry automatically.');
  }
}

function isHandoff(value:unknown){
  if(typeof value!=='object'||!value||Array.isArray(value))return false;
  const task=value as Body;
  return ['role','inputPath','contractPath','baselinePath'].every(k=>typeof task[k]==='string'&&task[k].length>0)
    &&['contractSha256','handoffId'].every(k=>typeof task[k]==='string'&&/^[a-f0-9]{64}$/.test(task[k]))
    &&task.inputSha256===task.handoffId&&Array.isArray(task.evidence)&&task.evidence.length>0;
}
