// Public help and diagnostics. Command and result validators stay internal.
import { workspaceActions, workspaceResultDefinitions } from "./workspace.ts";

const cliOutputs = {
  "cli-help": {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "additionalProperties": false,
    "definitions": {
      "HelpExample": {
        "additionalProperties": false,
        "properties": {
          "command": {
            "type": "string"
          },
          "task": {
            "type": "string"
          }
        },
        "required": [
          "task",
          "command"
        ],
        "type": "object"
      }
    },
    "description": "Task-oriented local command discovery. No runtime or source preparation.",
    "properties": {
      "command": {
        "type": "string"
      },
      "commands": {
        "items": {
          "type": "string"
        },
        "type": "array"
      },
      "examples": {
        "items": {
          "$ref": "#/definitions/HelpExample"
        },
        "type": "array"
      },
      "help": {
        "type": "string"
      },
      "next": {
        "items": {
          "type": "string"
        },
        "type": "array"
      },
      "outputVersion": {
        "maximum": 1,
        "minimum": 1,
        "type": "integer"
      }
    },
    "required": [
      "outputVersion",
      "command",
      "commands",
      "help",
      "examples",
      "next"
    ],
    "title": "Help",
    "type": "object"
  },
  "doctor-response": {
    $schema: "http://json-schema.org/draft-07/schema#",
    title: "Response",
    type: "object",
    additionalProperties: false,
    definitions: { Status: { enum: ["pass", "warning", "fail"] } },
    properties: {
      outputVersion: { const: 3 },
      action: { const: "doctor" },
      status: { $ref: "#/definitions/Status" },
      version: { type: "string" },
      scannedSources: { const: false },
      networkUsed: { const: false },
      checks: {
        type: "array", minItems: 3, maxItems: 3,
        items: {
          type: "object", additionalProperties: false,
          properties: {
            id: { enum: ["installation", "path", "runtime"] },
            status: { $ref: "#/definitions/Status" },
            message: { type: "string" },
            repair: { type: "string" }
          },
          required: ["id", "status", "message"]
        }
      }
    },
    required: ["outputVersion", "action", "status", "version", "scannedSources", "networkUsed", "checks"]
  }
};
export const contracts = {
  ...cliOutputs,
  command: { oneOf: workspaceActions },
  result: {
    $schema: 'http://json-schema.org/draft-07/schema#',
    oneOf: [
      { $ref: '#/definitions/AgentList' },
      { $ref: '#/definitions/ModelList' },
      { $ref: '#/definitions/DiagnosisResult' },
      { $ref: '#/definitions/CheckResult' },
      { $ref: '#/definitions/ImprovementResult' },
      { $ref: '#/definitions/AssessmentResult' },
      { $ref: '#/definitions/ChangeResult' },
      { $ref: '#/definitions/SkillEvaluation' },
      { $ref: '#/definitions/EvaluationResult' },
      { $ref: '#/definitions/ExplorationResult' },
      { $ref: '#/definitions/ReflectionResult' },
      { $ref: '#/definitions/LessonResult' },
      { $ref: '#/definitions/TaskList' },
      { $ref: '#/definitions/TaskResult' },
      { $ref: '#/definitions/CaseResult' },
      { $ref: '#/definitions/SuiteResult' },
    ],
    definitions: workspaceResultDefinitions,
  },
};
