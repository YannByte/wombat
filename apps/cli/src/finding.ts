import {invalidInput} from './human-input.js';

export function checkReference(value:string) {
  const [checkId,findingId,...extra]=value.split(':');
  if (!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(checkId) ||
      extra.length || findingId!==undefined && !/^[a-f0-9]{64}$/.test(findingId)) invalidInput(value);
  return {checkId,findingId};
}
