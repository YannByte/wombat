// Evaluation retains the native turn and owns the session lifetime.
type Observation=Readonly<{status:'completed'|'failed'|'aborted'|'interrupted';response?:string;reason?:string}>;
export type Solver=(prompt:string,session:{send(text:string):Promise<Observation>})=>Promise<Observation>;
