export interface QueryOptions {
  render?: import('./application/report.js').ReportRendererPort;
  progress?:(message:string)=>void;
  signal?: AbortSignal;
  stepDeadline?:number;
}
