import { spawnSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { compile } from "json-schema-to-typescript";
import Ajv from "ajv";
import standalone from "ajv/dist/standalone/index.js";
import ucs2lengthModule from "ajv/dist/runtime/ucs2length.js";
// Ajv's default standalone helper uses CommonJS require even for ESM output.
// Reuse its Unicode implementation inline so portable validators need no runtime dependency.
const ucs2length = ucs2lengthModule.default ?? ucs2lengthModule;
ucs2length.code = ucs2length.toString();
const agentResultSchemas={};
const agentMethodsBySchema={'harness-response':'harness'};
function contractVersion(name,schema) {
  const request=schema.$comment?.match(/^Wombat request protocol (\d+)$/);
  if(request)return Number(request[1]);
  const direct=schema.properties?.outputVersion;
  if(Number.isInteger(direct?.const))return direct.const;
  if(direct?.minimum===direct?.maximum && Number.isInteger(direct?.minimum))return direct.minimum;
  return 1;
}
for (const [op, name] of [["schema_harness_response","harness-response"],["schema_cli_help","cli-help"],["schema_agent_error","agent-error"],["schema_agent_request","agent-request"],["schema_agent_description","agent-description"],["schema_doctor_response","doctor-response"],["schema_skill_discovery","skill-discovery"]]) {
  const result = spawnSync(process.env.WOMBAT_SCHEMA_CORE ?? (process.platform === 'win32' ? "core/target/debug/wombat-core.exe" : "core/target/debug/wombat-core"), [], {
    input: JSON.stringify({ op, args: {} }),
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr);
  const response = JSON.parse(result.stdout);
  if (!response.ok) throw new Error(response.error);
  const schema = response.value;
  const normalize = (v) => {
    if (!v || typeof v !== "object") return;
    if (["uint8", "uint32", "uint64", "uint", "usize"].includes(v.format)) {
      const maximum = v.format === "uint8" ? 255 : v.format === "uint32" ? 4294967295 : 9007199254740991;
      v.maximum = Math.min(v.maximum ?? maximum, maximum);
      delete v.format;
    }
    if (v.format === "int64") { v.minimum = Math.max(v.minimum ?? -9007199254740991, -9007199254740991); v.maximum = Math.min(v.maximum ?? 9007199254740991, 9007199254740991); delete v.format; }
    if (["double", "float"].includes(v.format)) delete v.format;
    Object.values(v).forEach(normalize);
  };
  normalize(schema);
  const ajv = new Ajv({ code: { source: true, esm: true }, strict: true });
  const validate = ajv.compile(schema);
  const rootType=name==='cli-help'?'Help':name==='agent-error'?'ErrorOutput':name==='agent-description'?'Description':name==='skill-discovery'?'Discovery':name.endsWith('request')?'Request':'Response';
  if(agentMethodsBySchema[name])agentResultSchemas[agentMethodsBySchema[name]]=schema;
  const outputs = {
    [`docs/schemas/${name}-v${contractVersion(name,schema)}.schema.json`]:
      JSON.stringify(schema, null, 2) + "\n",
    [`client/src/generated/${name}.ts`]: await compile(schema, rootType, {
      bannerComment: "/* Generated from Rust. Run pnpm contracts:generate. */",
      additionalProperties: false,
    }),
    [`client/src/generated/validate-${name}.js`]: standalone.default
      ? standalone.default(ajv, validate)
      : standalone(ajv, validate),
  };
  if(name === 'agent-request') {
    outputs[`client/src/generated/schema-${name}.js`] = '/* Generated from Rust. Run pnpm contracts:generate. */\nexport const schema = '+JSON.stringify(schema)+';\n';
    outputs[`client/src/generated/schema-${name}.d.ts`] = 'export const schema: Readonly<Record<string, unknown>>;\n';
  }
  outputs[`client/src/generated/validate-${name}.d.ts`] = `import type { ${rootType} } from './${name}.js';\nexport function validate(value: unknown): value is ${rootType};\nexport namespace validate { let errors: readonly {instancePath:string;schemaPath:string;keyword:string;params:Record<string,unknown>;message?:string}[] | null; }\n`;
  for (const [file, content] of Object.entries(outputs)) {
    if (process.argv.includes("--check")) {
      if ((await readFile(file, "utf8")) !== content)
        throw new Error(`Contract drift: ${file}`);
    } else await writeFile(file, content);
  }
}

for(const [file,content] of Object.entries({
 'client/src/generated/schema-agent-results.js':'/* Generated from Rust. Run pnpm contracts:generate. */\nexport const schemas = '+JSON.stringify(agentResultSchemas)+';\n',
 'client/src/generated/schema-agent-results.d.ts':'export const schemas: Readonly<Record<string, Readonly<Record<string, unknown>>>>;\n',
})) {
 if(process.argv.includes('--check')){if(await readFile(file,'utf8')!==content)throw new Error(`Contract drift: ${file}`);}
 else await writeFile(file,content);
}
