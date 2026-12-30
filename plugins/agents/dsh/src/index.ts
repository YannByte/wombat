export { dshPlugin } from './plugin.js';
export { dshStaticAdapter, resolveDshProjectRoot } from './static.js';
export { dshSource } from './source.js';
export { dshSessions, dshVersion, dshModels } from './session.js';
export { parseDshModelRoute, validateDshModelSettings, type DshModelRoute } from './model.js';
export { inspectDshLauncher, extractLauncherTarget, resolveDshExecutable, type DshLauncherBinding } from './launcher.js';
export { trustedHeadlessPatch, trustedGateway } from './isolation.js';
export {
  parseNdjsonLines, locateNativeSession, snapshotFrozenInstructions, verifyDshTurn,
  type DshStreamSummary, type DshNativeSessionRecord, type VerifyDshTurnInput,
} from './evidence.js';
export { DSH_HEADLESS_ARGS } from './process.js';
