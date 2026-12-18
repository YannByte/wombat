// Canonical public contract definitions. The generator emits validators, types, and documentation.
import { workspaceActions, workspaceResultDefinitions } from "./workspace.ts";

const original = {
  "agent-description": {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "properties": {
      "operations": {
        "type": "array",
        "items": {
          "type": "object",
          "additionalProperties": false,
          "required": ["name", "description", "input", "output", "effects"],
          "properties": {
            "name": { "type": "string", "minLength": 1 },
            "description": { "type": "string", "minLength": 1 },
            "input": { "type": "string", "minLength": 1 },
            "output": { "type": "string", "minLength": 1 },
            "effects": { "type": "array", "minItems": 1, "uniqueItems": true,
              "items": { "type": "string", "enum": ["read","model","execute","asset","write","export"] } }
          }
        }
      },
      "inputSchema": true,
      "methodDescriptions": {
        "additionalProperties": {
          "type": "string"
        },
        "type": "object"
      },
      "methods": {
        "items": {
          "type": "string"
        },
        "type": "array"
      },
      "outputSchema": true,
      "outputVersion": {
        "minimum": 0,
        "type": "integer",
        "maximum": 4294967295
      },
      "runtimeVersion": {
        "type": "string"
      },
      "selectedMethod": {
        "type": [
          "string",
          "null"
        ]
      },
      "stdinBytes": {
        "minimum": 0,
        "type": "integer",
        "maximum": 9007199254740991
      },
      "stdinTimeoutMs": {
        "minimum": 0,
        "type": "integer",
        "maximum": 9007199254740991
      },
      "stdoutBytes": {
        "minimum": 0,
        "type": "integer",
        "maximum": 9007199254740991
      }
    },
    "required": [
      "outputVersion",
      "runtimeVersion",
      "methods",
      "methodDescriptions",
      "operations",
      "stdinBytes",
      "stdinTimeoutMs",
      "stdoutBytes"
    ],
    "title": "Description",
    "type": "object"
  },
  "agent-error": {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "definitions": {
      "Error": {
        "properties": {
          "code": {
            "type": "string"
          },
          "details": {
            "anyOf": [
              {
                "$ref": "#/definitions/InputErrorDetails"
              },
              {
                "type": "null"
              }
            ]
          },
          "message": {
            "type": "string"
          },
          "recovery": {
            "$ref": "#/definitions/Recovery"
          }
        },
        "required": [
          "code",
          "message",
          "recovery"
        ],
        "type": "object"
      },
      "InputErrorDetails": {
        "additionalProperties": false,
        "properties": {
          "fields": {
            "items": {
              "$ref": "#/definitions/InputErrorField"
            },
            "maxItems": 4,
            "type": "array"
          },
          "schemaCommand": {
            "type": "string"
          }
        },
        "required": [
          "fields",
          "schemaCommand"
        ],
        "type": "object"
      },
      "InputErrorField": {
        "additionalProperties": false,
        "properties": {
          "path": {
            "maxLength": 256,
            "type": "string"
          },
          "reason": {
            "maxLength": 160,
            "type": "string"
          }
        },
        "required": [
          "path",
          "reason"
        ],
        "type": "object"
      },
      "Recovery": {
        "enum": [
          "read_schema",
          "narrow_query",
          "check_setup",
          "inspect_state",
          "none"
        ],
        "type": "string"
      }
    },
    "properties": {
      "error": {
        "$ref": "#/definitions/Error"
      },
      "outputVersion": {
        "minimum": 0,
        "type": "integer",
        "maximum": 4294967295
      }
    },
    "required": [
      "outputVersion",
      "error"
    ],
    "title": "ErrorOutput",
    "type": "object"
  },
  "agent-request": {
    "$comment": "Wombat request protocol 7",
    "$schema": "http://json-schema.org/draft-07/schema#",
    "oneOf": [
      {
        "additionalProperties": false,
        "description": "Check workspace configuration, compare a task, or review and apply a change.",
        "properties": {
          "method": {
            "const": "harness",
            "type": "string"
          },
          "params": {
            "$ref": "#/definitions/Request"
          }
        },
        "required": [
          "method",
          "params"
        ],
        "type": "object"
      }
    ],
    "title": "Request",
    "description": "Check workspace configuration, compare a task, or review and apply a change."
  },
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
const request = original['agent-request'];
export const contracts = {
  ...original,
  'agent-request': { ...request, definitions: { Request: { oneOf: workspaceActions } } },
  'harness-response': {
    $schema: request.$schema, $comment: 'Wombat result protocol 5',
    oneOf: [
      { $ref: '#/definitions/AgentList' },
      { $ref: '#/definitions/ModelList' },
      { $ref: '#/definitions/CheckResult' },
      { $ref: '#/definitions/ImprovementResult' },
      { $ref: '#/definitions/AssessmentResult' },
      { $ref: '#/definitions/ApprovalResult' },
      { $ref: '#/definitions/ChangeResult' },
      { $ref: '#/definitions/SkillEvaluation' },
      { $ref: '#/definitions/EvaluationResult' },
      { $ref: '#/definitions/ExplorationResult' },
      { $ref: '#/definitions/ReflectionResult' },
      { $ref: '#/definitions/LessonResult' },
      { $ref: '#/definitions/TaskResult' },
      { $ref: '#/definitions/CaseResult' },
      { $ref: '#/definitions/SuiteResult' },
      { $ref: '#/definitions/ReportResult' },
    ],
    definitions: workspaceResultDefinitions,
  },
};
