import { contracts } from "../protocol/contracts/schemas.ts";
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
  const request=schema.$comment?.match(/^Wombat (?:request|result) protocol (\d+)$/);
  if(request)return Number(request[1]);
  const direct=schema.properties?.outputVersion;
  if(Number.isInteger(direct?.const))return direct.const;
  if(direct?.minimum===direct?.maximum && Number.isInteger(direct?.minimum))return direct.minimum;
  return 1;
}
for (const [name, schema] of Object.entries(contracts)) {
  const ajv = new Ajv({ code: { source: true, esm: true }, strict: true });
  const validate = ajv.compile(schema);
  const rootType=name==='cli-help'?'Help':name==='agent-error'?'ErrorOutput':name==='agent-description'?'Description':name==='skill-discovery'?'Discovery':name.endsWith('request')?'Request':'Response';
  if(agentMethodsBySchema[name])agentResultSchemas[agentMethodsBySchema[name]]=schema;
  const outputs = {
    [`docs/schemas/${name}-v${contractVersion(name,schema)}.schema.json`]:
      JSON.stringify(schema, null, 2) + "\n",
    [`protocol/src/generated/${name}.ts`]: await compile(schema, rootType, {
      bannerComment: "/* Generated from TypeScript contracts. Run pnpm contracts:generate. */",
      additionalProperties: false, ignoreMinAndMaxItems: true,
    }),
    [`protocol/src/generated/validate-${name}.js`]: standalone.default
      ? standalone.default(ajv, validate)
      : standalone(ajv, validate),
  };
  if(name === 'agent-request') {
    outputs[`protocol/src/generated/schema-${name}.js`] = '/* Generated from TypeScript contracts. Run pnpm contracts:generate. */\nexport const schema = '+JSON.stringify(schema)+';\n';
    outputs[`protocol/src/generated/schema-${name}.d.ts`] = 'export const schema: Readonly<Record<string, unknown>>;\n';
  }
  outputs[`protocol/src/generated/validate-${name}.d.ts`] = `import type { ${rootType} } from './${name}.js';\nexport function validate(value: unknown): value is ${rootType};\nexport namespace validate { let errors: readonly {instancePath:string;schemaPath:string;keyword:string;params:Record<string,unknown>;message?:string}[] | null; }\n`;
  for (const [file, content] of Object.entries(outputs)) {
    if (process.argv.includes("--check")) {
      if ((await readFile(file, "utf8")) !== content)
        throw new Error(`Contract drift: ${file}`);
    } else await writeFile(file, content);
  }
}

// Validate individual records without constructing a public request or response.
// Each definition is shared by the public schema and its owning plugin.
function recordValidators() {
  const ajv=new Ajv({code:{source:true,esm:true},strict:true,inlineRefs:false});
  const actions=contracts['agent-request'].definitions.Request.oneOf;
  const definitions=contracts['harness-response'].definitions;
  const targets=['EvaluationCase','CaseResult','CheckResult','ImprovementResult','TaskResult','LessonRevision',
    'EvaluationPlan','EvaluationRun','SkillEvaluation','AssessmentResult','SuiteResult',
    'ReflectionResult','ExplorationResult','DeliverySelection'];
  const records={...definitions,ImprovementPlan:definitions.EvaluationResult.properties.improvement};
  const exports={};
  const declarations=[
    "import type * as Model from './harness-response.js';",
    "import type { Command } from '../contracts.js';",
  ];
  function include(name,type) {
    exports['is'+name]='records#/definitions/'+name;
    declarations.push('export function is'+name+'(value: unknown): value is '+type+';');
  }
  for (const name of targets) include(name,'Model.'+name);
  include('ImprovementPlan',"NonNullable<Model.EvaluationResult['improvement']>");
  for (const [name,action] of [['CheckQuery','check'],['PlanRequest','evaluation_plan']]) {
    records[name]={oneOf:actions.filter(item=>item.properties.action.const===action)};
    include(name,"Extract<Command,{action:'"+action+"'}>");
  }
  ajv.addSchema({definitions:records},'records');
  return {
    'protocol/src/generated/validate-records.js':(standalone.default??standalone)(ajv,exports),
    'protocol/src/generated/validate-records.d.ts':declarations.join('\n')+'\n',
  };
}

for(const [file,content] of Object.entries({
 ...recordValidators(),
 'protocol/src/generated/schema-agent-results.js':'/* Generated from TypeScript contracts. Run pnpm contracts:generate. */\nexport const schemas = '+JSON.stringify(agentResultSchemas)+';\n',
 'protocol/src/generated/schema-agent-results.d.ts':'export const schemas: Readonly<Record<string, Readonly<Record<string, unknown>>>>;\n',
})) {
 if(process.argv.includes('--check')){if(await readFile(file,'utf8')!==content)throw new Error(`Contract drift: ${file}`);}
 else await writeFile(file,content);
}
