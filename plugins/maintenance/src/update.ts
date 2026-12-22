import { createHash } from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fault,installation,readRelease,regular,releaseId,safeIdentity} from './installation.js';
import {
  accessSync,
  constants,
  createReadStream,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  rmdirSync,
  writeFileSync,
} from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {CoreError} from '@wombat/runtime/contracts';

const repository = 'YannByte/wombat';
const maximumArchiveBytes = 400 * 1024 * 1024;
const maximumMetadataBytes = 4 * 1024 * 1024;

interface ReleaseAsset {
  target: string;
  archive: string;
  sha256: string;
  bytes: number;
}
interface ReleaseSet {
  format: number;
  version: string;
  source: string;
  sourceSha256: string;
  assets: ReleaseAsset[];
}
export interface UpdateResult {
  outputVersion: 1;
  action: 'update';
  currentVersion: string;
  availableVersion: string;
  updateAvailable: boolean;
  updated: boolean;
  cleanupPending?:boolean;
  checked: boolean;
  target: string;
}

function target(): string {
  const value = `${process.platform}-${process.arch}`;
  if (!['darwin-arm64', 'darwin-x64', 'linux-x64', 'linux-arm64', 'win32-x64'].includes(value))
    throw fault('UNSUPPORTED',value);
  return value;
}

function releaseBase(version: string): string {
  if (version === 'latest') return `https://github.com/${repository}/releases/latest/download`;
  return `https://github.com/${repository}/releases/download/${version.startsWith('v') ? version : `v${version}`}`;
}

async function* httpChunks(url: string, maximumBytes: number,signal:AbortSignal): AsyncGenerator<Uint8Array> {
  const result = await fetch(url, {
    redirect: 'follow',
    signal,
  });
  if (!result.ok || !result.body) {
    await result.body?.cancel();
    throw fault('DOWNLOAD_FAILED',String(result.status));
  }
  if (Number(result.headers.get('content-length') ?? 0) > maximumBytes) {
    await result.body.cancel();
    throw fault('DOWNLOAD_TOO_LARGE');
  }
  const reader = result.body.getReader();
  let complete = false;
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) {
        complete = true;
        break;
      }
      yield chunk.value;
    }
  } finally {
    try {
      if (!complete) await reader.cancel();
    } finally {
      reader.releaseLock();
    }
  }
}

async function* boundedDownload(url: string, maximumBytes: number,signal:AbortSignal): AsyncGenerator<Uint8Array> {
  const source =
    new URL(url).protocol === 'file:'
      ? createReadStream(fileURLToPath(url),{signal})
      : httpChunks(url, maximumBytes,signal);
  let bytes = 0;
  for await (const chunk of source) {
    // Node file streams expose an untyped chunk; both inputs must remain bytes.
    if (!(chunk instanceof Uint8Array))
      throw fault('DOWNLOAD_FAILED');
    bytes += chunk.byteLength;
    if (bytes > maximumBytes) throw fault('DOWNLOAD_TOO_LARGE');
    yield chunk;
  }
}

async function downloadText(url: string,signal:AbortSignal): Promise<string> {
  const chunks: Uint8Array[] = [];
  for await (const chunk of boundedDownload(url, maximumMetadataBytes,signal)) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function downloadFile(
  url: string,
  destination: string,signal:AbortSignal,
): Promise<{ sha256: string; bytes: number }> {
  const digest = createHash('sha256');
  let bytes = 0;
  try {
    const measured = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        bytes += chunk.byteLength;
        digest.update(chunk);
        callback(null, chunk);
      },
    });
    await pipeline(
      boundedDownload(url, maximumArchiveBytes,signal),
      measured,
      createWriteStream(destination, { flags: 'wx' }),{signal},
    );
  } catch (error) {
    rmSync(destination, { force: true });
    throw error;
  }
  return { sha256: digest.digest('hex'), bytes };
}

async function runTar(args:string[],cwd:string,signal:AbortSignal) {
  const program=process.platform==='win32'?path.join(process.env.SystemRoot??'C:\\Windows','System32','tar.exe'):'/usr/bin/tar';
  try{
    const result=await promisify(execFile)(program,args,{cwd,signal,killSignal:'SIGKILL',timeout:120000,
      env:{LANG:'C',PATH:'/usr/bin:/bin'},encoding:'utf8',maxBuffer:16*1024*1024});
    return result.stdout;
  }catch{throw fault('EXTRACT_FAILED');}
}
async function validateArchive(archive: string,signal:AbortSignal) {
  const directory = path.dirname(archive),
    filename = path.basename(archive);
  const names = (await runTar(['-tzf', filename], directory,signal)).split(/\r?\n/).filter(Boolean);
  if (!names.length || names.length > 10_000) throw fault('INVALID_ARCHIVE');
  for (const name of names) {
    const normalized = name.replace(/\/$/, '');
    if (
      !normalized ||
      normalized.includes('\\') ||
      normalized.startsWith('/') ||
      (normalized !== 'wombat' && !normalized.startsWith('wombat/')) ||
      normalized.split('/').some((part) => !part || part === '..' || part === '.' || part.includes(':'))
    )
      throw fault('INVALID_ARCHIVE');
  }
  const rows = (await runTar(['-tvzf', filename], directory,signal)).split(/\r?\n/).filter(Boolean);
  if (rows.length !== names.length || rows.some((row) => !['-', 'd'].includes(row[0])))
    throw fault('INVALID_ARCHIVE');
}

function validateTree(directory: string, budget = { entries: 10_000 }): void {
  for (const name of readdirSync(directory)) {
    if (--budget.entries < 0) throw fault('INVALID_ARCHIVE');
    const entry = path.join(directory, name),
      stat = lstatSync(entry);
    if (stat.isSymbolicLink() || (!stat.isDirectory() && !stat.isFile()))
      throw fault('INVALID_ARCHIVE');
    if (stat.isDirectory()) validateTree(entry, budget);
  }
}

type UpdateOptions={entryFile:string;version?:string;check?:boolean;baseUrl?:string;signal?:AbortSignal};
export async function updateInstalled(options:UpdateOptions):Promise<UpdateResult> {
  const deadline=AbortSignal.timeout(180_000);
  const signal=options.signal?AbortSignal.any([options.signal,deadline]):deadline;
  try {
    signal.throwIfAborted();
    return await perform(options,signal);
  } catch(error) {
    if(options.signal?.aborted)throw new CoreError('CANCELLED','Cancelled');
    if(deadline.aborted)throw fault('TIMEOUT');
    if(error instanceof CoreError)throw error;
    if(error instanceof SyntaxError)throw fault('INVALID_METADATA');
    throw fault('DOWNLOAD_FAILED');
  }
}

async function perform(options:UpdateOptions,signal:AbortSignal):Promise<UpdateResult>{
  const version=options.version??'latest';
  if(version!=='latest'&&!/^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/.test(version))throw fault('INVALID_METADATA');
  const installed=installation(options.entryFile);
  const platform = target(),
    base = options.baseUrl ?? releaseBase(options.version ?? 'latest');
  const set = JSON.parse(await downloadText(`${base}/release-set.json`,signal)) as ReleaseSet;
  if (
    set?.format !== 1 || !Array.isArray(set.assets) || typeof set.version!=='string' ||
    version!=='latest' && version.replace(/^v/,'')!==set.version ||
    !safeIdentity(set.version) || set.version.length>64 ||
    !/^[0-9a-f]{40}$/.test(set.source) ||
    !/^[0-9a-f]{64}$/.test(set.sourceSha256)
  )
    throw fault('INVALID_METADATA');
  const candidates=set.assets.filter(item=>item?.target===platform);
  const asset=candidates.length===1?candidates[0]:undefined;
  if (
    !asset ||
    asset.archive !== `wombat-${platform}.tar.gz` ||
    !/^[0-9a-f]{64}$/.test(asset.sha256) ||
    !Number.isSafeInteger(asset.bytes) ||
    asset.bytes <= 0 ||
    asset.bytes > maximumArchiveBytes
  )
    throw fault('INVALID_METADATA');
  const current =
    installed.release.version === set.version &&
    installed.release.source === set.source &&
    installed.release.sourceSha256 === set.sourceSha256;
  const result: UpdateResult = {
    outputVersion: 1,
    action: 'update',
    currentVersion: installed.release.version,
    availableVersion: set.version,
    updateAvailable: !current,
    updated: false,
    checked: Boolean(options.check),
    target: platform,
  };
  if (current || options.check) return result;

  const checksums = await downloadText(`${base}/SHA256SUMS`,signal);
  const checksum = checksums
    .split(/\r?\n/)
    .map((line) => line.match(/^([0-9a-f]{64})  ([^/\\]+)$/))
    .find((match) => match?.[2] === asset.archive)?.[1];
  if (checksum !== asset.sha256) throw fault('INVALID_CHECKSUM');
  const versions=path.join(installed.root,'versions');
  const scratch=mkdtempSync(path.join(installed.root,'.update-'));
  try {
    const archive = path.join(scratch, asset.archive);
    const downloaded = await downloadFile(`${base}/${asset.archive}`, archive,signal);
    if (downloaded.sha256 !== asset.sha256 || downloaded.bytes !== asset.bytes)
      throw fault('INVALID_CHECKSUM');
    await validateArchive(archive,signal);
    const extracted = path.join(scratch, 'extracted');
    mkdirSync(extracted);
    await runTar(['-xzf', asset.archive, '-C', 'extracted'], scratch,signal);
    const payload = path.join(extracted, 'wombat');
    validateTree(payload);
    const verify=(directory:string)=>{
      const release=readRelease(directory);
      const runtime=path.join(directory,'runtime');
      const binary=path.join(runtime,process.platform==='win32'?'node.exe':'node');
      if(release.version!==set.version||release.source!==set.source||release.sourceSha256!==set.sourceSha256||
          release.target!==platform||!lstatSync(runtime).isDirectory()||
          !regular(binary)||!statSync(binary).size||!statSync(path.join(directory,'lib/wombat.js')).size)
        throw fault('INVALID_ARCHIVE');
      try{accessSync(binary,constants.X_OK);}catch{throw fault('INVALID_ARCHIVE');}
      return releaseId(release);
    };
    const identity=verify(payload);
    if(!safeIdentity(identity)||identity===installed.currentId)throw fault('INVALID_ARCHIVE');
    const destination=path.join(versions,identity);
    const lock=path.join(installed.root,'.update-lock');
    signal.throwIfAborted();
    try{mkdirSync(lock,{mode:0o700});}catch{throw fault('BUSY');}
    try{
      const confirm=()=>{
        const current=installation(options.entryFile);
        if(current.currentId!==installed.currentId || current.release.source!==installed.release.source ||
          current.release.sourceSha256!==installed.release.sourceSha256)throw fault('NOT_CURRENT');
      };
      confirm();
      const existing=lstatSync(destination,{throwIfNoEntry:false});
      if(existing){
        if(!existing.isDirectory())throw fault('INVALID_ARCHIVE');
        validateTree(destination);
        verify(destination);
        // Never activate a different payload under a previously verified identity.
        await compareFiles(payload,destination,signal);
      } else renameSync(payload,destination);
      try {
        const staged=path.join(scratch,'current.txt');
        writeFileSync(staged,identity+'\n',{flag:'wx'});
        signal.throwIfAborted();
        confirm();
        // Atomic replacement on supported platforms leaves the old pointer intact on failure.
        try{renameSync(staged,path.join(installed.root,'current.txt'));}
        catch{
          try{confirm();}catch{throw fault('RECOVERY');}
          throw fault('SWITCH_FAILED');
        }
        result.updated=true;
      }catch(error){
        // An external installer may have selected our payload while we were staging.
        if(!existing){
          try{confirm();}catch{throw error;}
          rmSync(destination,{recursive:true,force:true});
        }
        throw error;
      }
      try{
        for(const name of readdirSync(versions)){
          if(name===identity||name===installed.currentId||!safeIdentity(name))continue;
          const dir=path.join(versions,name);
          try{
            const old=readRelease(dir);
            if(old.target!==platform||releaseId(old)!==name)continue;
            validateTree(dir);
          }catch{continue;}
          if(readFileSync(path.join(installed.root,'current.txt'),'utf8').trim()!==identity)break;
          rmSync(dir,{recursive:true,force:true});
        }
      }catch{result.cleanupPending=true;}
    } finally{
      try{rmdirSync(lock);}catch{if(result.updated)result.cleanupPending=true;else throw fault('RECOVERY');}
    }
    return result;
  } finally{
    try{rmSync(scratch,{recursive:true,force:true,maxRetries:3,retryDelay:100});}
    catch{if(result.updated) result.cleanupPending=true;else throw fault('RECOVERY');}
  }
}

async function compareFiles(expected:string,existing:string,signal:AbortSignal,root=true){
  const names=new Set(readdirSync(expected));
  for(const name of readdirSync(existing)){
    if(!names.has(name)&&!(root&&name==='cache'))throw fault('INVALID_ARCHIVE');
  }
  const digest=async(file:string)=>{
    const hash=createHash('sha256');
    for await(const chunk of createReadStream(file,{signal}))hash.update(chunk);
    return hash.digest('hex');
  };
  for(const name of names){
    signal.throwIfAborted();
    const a=path.join(expected,name),b=path.join(existing,name);
    if(lstatSync(a).isDirectory()){
      if(!lstatSync(b,{throwIfNoEntry:false})?.isDirectory())throw fault('INVALID_ARCHIVE');
      await compareFiles(a,b,signal,false);
    }else if(!regular(b,statSync(a).size)||statSync(b).size!==statSync(a).size||await digest(a)!==await digest(b))
      throw fault('INVALID_ARCHIVE');
  }
}
