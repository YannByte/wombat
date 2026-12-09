import { Readable } from "node:stream";
import {
  CoreError,
  validateAgentRequest,
  requestValidationError,
  type AgentErrorOutput,
} from "@wombat/client";
import { requestHarness } from "@wombat/client/node";
import { t } from "@wombat/client/locale";
import { OUTPUT_BYTES } from "./agent-limits.js";
import { readJsonInput } from "./json-input.js";
const invalid = () =>
  new CoreError("INVALID_ARGUMENT", "Invalid Agent request");
export function agentErrorOutput(
  error: unknown,
  cancelled = false,
): AgentErrorOutput {
  const code = cancelled
    ? "CANCELLED"
    : error instanceof CoreError && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)
      ? error.code
      : "INTERNAL_ERROR";
  const recovery: AgentErrorOutput["error"]["recovery"] =
    code === "INVALID_ARGUMENT"
      ? "read_schema"
      : ["RESOURCE_LIMIT", "OUTPUT_LIMIT", "INPUT_LIMIT"].includes(code)
        ? "narrow_query"
          : [
                  "CODEX_UNAVAILABLE",
                  "CORE_UNAVAILABLE",
                  "SKILL_RUNTIME_MISMATCH",
                  "SKILL_RESOURCE_CHANGED",
                ].includes(code)
              ? "check_setup"
              : code === "CANCELLED"
                ? "none"
                : "inspect_state";
  const message = t(
    code === "INVALID_ARGUMENT"
      ? "cli.agent.invalid"
      : recovery === "narrow_query"
        ? "cli.agent.resource"
        : code === "CANCELLED"
          ? "common.cancelled"
          : "cli.agent.failure",
    { code },
  );
  let details:NonNullable<AgentErrorOutput['error']['details']>|undefined;
  const data=error instanceof CoreError?error.details:undefined;
  if(code==='INVALID_ARGUMENT'&&data&&typeof data==='object'&&'fields' in data&&Array.isArray(data.fields)) {
    const fields=data.fields.slice(0,4).flatMap((field:unknown)=>field&&typeof field==='object'&&'path' in field&&typeof field.path==='string'&&field.path.startsWith('/')&&'reason' in field&&typeof field.reason==='string'?[{path:field.path.replace(/[\x00-\x1f\x7f]/g,'').slice(0,256),reason:field.reason.replace(/[\x00-\x1f\x7f]/g,'').slice(0,160)}]:[]);
    const schemaCommand='schemaCommand' in data&&typeof data.schemaCommand==='string'&&/^wombat system api(?: harness)? --json$/.test(data.schemaCommand)?data.schemaCommand:'wombat system api --json';
    if(fields[0])details={fields:[fields[0]],schemaCommand};
  }
  return { outputVersion: 1, error: { code, message:message+(details?.fields[0]?' '+details.fields[0].path+': '+details.fields[0].reason:''), recovery,...(details?{details}:{}) } };
}
interface AgentHost {
  stdin?: Readable;
  stdout?: (text: string) => void;
  signal?: AbortSignal;
}
/** Agent entry accepts only generated product requests, never arbitrary dispatch or a shell. */
export async function runAgentCli(
  command: "api" | "call",
  argv: string[],
  host: AgentHost = {},
): Promise<number> {
  const stdout =
    host.stdout ??
    ((text) => {
      process.stdout.write(text);
    });
  const controller = new AbortController(),
    stop = () => controller.abort();
  const signal = host.signal
    ? AbortSignal.any([host.signal, controller.signal])
    : controller.signal;
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  try {
    let method: string | undefined;
    if(command==='api' && argv[0] && !argv[0].startsWith('-')) method=argv.shift();
    const seen = new Set<string>();
    for (let i = 0; i < argv.length; i++) {
      const [flag, inline] = argv[i].split(/=(.*)/s);
      if (seen.has(flag)) throw invalid();
      seen.add(flag);
      if (
        [
          "--json",
          "--help",
          "-h",
          ...(command === "api" ? ["--output-schema"] : []),
        ].includes(flag)
      ) {
        if (inline !== undefined) throw invalid();
        continue;
      }
      throw invalid();
    }
    if (seen.has("--output-schema") && !method) throw invalid();
    if (signal.aborted) throw new CoreError("CANCELLED", "Cancelled");
    if (command === "api" || seen.has("--help") || seen.has("-h")) {
      const { describeAgentApi } = await import("./agent-description.js");
      stdout(
        JSON.stringify(describeAgentApi(method, seen.has("--output-schema"))) +
          "\n",
      );
      return 0;
    }
    if (!host.stdin && process.stdin.isTTY) throw invalid();
    const request = await readJsonInput(host.stdin ?? process.stdin, signal);
    if (!validateAgentRequest(request)) {
      throw requestValidationError("harness",validateAgentRequest.errors);
    }
    const result = await requestHarness(request.params, { signal });
    if (signal.aborted) throw new CoreError("CANCELLED", "Cancelled");
    const encoded = JSON.stringify(result) + "\n";
    if (Buffer.byteLength(encoded) > OUTPUT_BYTES)
      throw new CoreError("OUTPUT_LIMIT", "Agent output budget exceeded");
    stdout(encoded);
    return result.phase === 'incomplete' && request.params.action === 'run' ? 2 : 0;
  } catch (error) {
    const output = agentErrorOutput(error, signal.aborted);
    stdout(JSON.stringify(output) + "\n");
    return output.error.code === "CANCELLED" ? 130 : 1;
  } finally {
    process.off("SIGINT", stop);
    process.off("SIGTERM", stop);
  }
}
