import {CoreError,type ReflectionResult} from '@wombat/protocol/contracts';
import type {ImprovementStorage} from '../storage.js';
import {reviewReflection} from './reflection.js';

export function reflectionReader(storage:ImprovementStorage) {
  return (requested:string,requirements:readonly {reflectionId?:string}[])=>{
    const project=storage.files.projectRoot(requested);
    const reflections=new Map<string,ReflectionResult|CoreError>();
    for (const {reflectionId:id} of requirements) {
      if (!id || reflections.has(id)) continue;
      try {
        if (storage.files.locate(id)?.project!==project)
          throw new CoreError('INVALID_ARGUMENT','Select evidence from the same workspace.');
        reflections.set(id,reviewReflection(storage,id));
      } catch (error) {
        if (!(error instanceof CoreError) || error.code==='WORKSPACE_BUSY') throw error;
        reflections.set(id,error);
      }
    }
    return reflections;
  };
}
