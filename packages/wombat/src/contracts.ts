export {CoreError} from '@wombat/runtime/contracts';
export type * from './generated/result.js';
export type {Command,Command as OperationInput} from './generated/command.js';
export type {Response as HarnessResult} from './generated/result.js';
export {validate as validateCommand} from './generated/validate-command.js';
export {validate as validateHarnessResult} from './generated/validate-result.js';
