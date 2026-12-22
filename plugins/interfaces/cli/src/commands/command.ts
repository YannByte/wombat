export function commandText(args:string[]) {
  const quote=(arg:string)=>/^[\w./:-]+$/.test(arg)?arg:"'"+arg.replaceAll("'","'\\''")+"'";
  return ['wombat',...args.map(quote)].join(' ');
}
export function projectCommand(project:string,...args:string[]){
  return commandText([...args,...project===process.cwd()?[]:['--project',project]]);
}
