export function codexDelivery(version:string) {
  const provider='plugins/wombat';
  const name='wombat';
  return {provider,
    marketplace:{name:'wombat-local',interface:{displayName:'Wombat'},plugins:[{
      name,source:{source:'local',path:'./'+provider},policy:{installation:'AVAILABLE',authentication:'ON_INSTALL'}
    }]},
    manifest:{name,version,description:'Improve Agent workflows and verify changes with local evidence.',
      skills:'./skills/',interface:{displayName:'Wombat',shortDescription:'Diagnose and improve Agent workflows'}}
  };
}
export async function installCodex(source:string,invoke:(args:string[])=>Promise<string>){
  await invoke(['plugin','marketplace','add',source,'--json']);
  const receipt=JSON.parse(await invoke(['plugin','add','wombat@wombat-local','--json']));
  if(typeof receipt?.installedPath!=='string'||!receipt.installedPath)throw Error('Codex did not confirm the installation');
  return receipt.installedPath;
}
