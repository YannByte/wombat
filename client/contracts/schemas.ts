// Canonical public contract definitions. The generator emits validators, types, and documentation.
import { workspaceActions, workspaceResultDefinitions } from "./workspace.ts";

const original = {
  "agent-description": {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "properties": {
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
    "$comment": "Wombat request protocol 4",
    "$schema": "http://json-schema.org/draft-07/schema#",
    "definitions": {
      "Check": {
        "oneOf": [
          {
            "additionalProperties": false,
            "description": "Exact observed shell invocation. Wombat compares evidence and never runs this string.",
            "properties": {
              "command": {
                "type": "string"
              },
              "id": {
                "type": "string"
              },
              "kind": {
                "const": "command",
                "type": "string"
              }
            },
            "required": [
              "kind",
              "id",
              "command"
            ],
            "type": "object"
          },
          {
            "additionalProperties": false,
            "description": "Exact content of a named output within the isolated workspace.",
            "properties": {
              "equals": {
                "type": "string"
              },
              "id": {
                "type": "string"
              },
              "kind": {
                "const": "file",
                "type": "string"
              },
              "path": {
                "type": "string"
              }
            },
            "required": [
              "kind",
              "id",
              "path",
              "equals"
            ],
            "type": "object"
          }
        ]
      },
      "Request": {
        "oneOf": [
          {
            "additionalProperties": false,
            "description": "Freeze project files and checks for explicit review before starting model calls.",
            "properties": {
              "action": {
                "const": "trial_plan",
                "type": "string"
              },
              "checks": {
                "items": {
                  "$ref": "#/definitions/Check"
                },
                "type": "array"
              },
              "files": {
                "items": {
                  "type": "string"
                },
                "type": "array"
              },
              "includeGlobalInstructions": {
                "default": false,
                "type": "boolean"
              },
              "project": {
                "type": "string"
              },
              "task": {
                "type": "string"
              },
              "configurationHost": {
                "type": "string",
                "enum": [
                  "codex",
                  "claude-code"
                ]
              },
              "executionHost": {
                "type": "string",
                "enum": [
                  "codex",
                  "claude-code"
                ]
              }
            },
            "required": [
              "action",
              "project",
              "task",
              "files",
              "checks"
            ],
            "type": "object"
          },
          {
            "additionalProperties": false,
            "properties": {
              "action": {
                "const": "trial_run",
                "type": "string"
              },
              "trialId": {
                "type": "string"
              }
            },
            "required": [
              "action",
              "trialId"
            ],
            "type": "object"
          },
          {
            "additionalProperties": false,
            "properties": {
              "action": {
                "const": "trial_status",
                "type": "string"
              },
              "trialId": {
                "type": "string"
              }
            },
            "required": [
              "action",
              "trialId"
            ],
            "type": "object"
          },
          {
            "additionalProperties": false,
            "properties": {
              "action": {
                "const": "trial_verify",
                "type": "string"
              },
              "trialId": {
                "type": "string"
              }
            },
            "required": [
              "action",
              "trialId"
            ],
            "type": "object"
          }
        ]
      }
    },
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
    "$schema": "http://json-schema.org/draft-07/schema#",
    "definitions": {
      "Discovery": {
        "properties": {
          "errorCode": {
            "type": [
              "string",
              "null"
            ]
          },
          "instances": {
            "items": {
              "$ref": "#/definitions/Instance"
            },
            "type": "array"
          },
          "parseErrorPaths": {
            "items": {
              "type": "string"
            },
            "maxItems": 32,
            "type": "array"
          },
          "status": {
            "$ref": "#/definitions/DiscoveryStatus"
          }
        },
        "required": [
          "status",
          "instances"
        ],
        "type": "object"
      },
      "DiscoveryStatus": {
        "enum": [
          "available",
          "ambiguous",
          "disabled",
          "missing",
          "unavailable",
          "selection_changed"
        ],
        "type": "string"
      },
      "InstallationCheck": {
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string"
          },
          "message": {
            "type": "string"
          },
          "repair": {
            "type": [
              "string",
              "null"
            ]
          },
          "status": {
            "$ref": "#/definitions/InstallationStatus"
          }
        },
        "required": [
          "id",
          "status",
          "message"
        ],
        "type": "object"
      },
      "InstallationStatus": {
        "enum": [
          "pass",
          "warning",
          "fail"
        ],
        "type": "string"
      },
      "Instance": {
        "additionalProperties": false,
        "properties": {
          "enabled": {
            "type": "boolean"
          },
          "name": {
            "type": "string"
          },
          "path": {
            "type": "string"
          }
        },
        "required": [
          "name",
          "path",
          "enabled"
        ],
        "type": "object"
      },
      "RuntimeCheck": {
        "properties": {
          "errorCode": {
            "type": [
              "string",
              "null"
            ]
          },
          "missingCapabilities": {
            "items": {
              "type": "string"
            },
            "type": "array"
          },
          "path": {
            "type": "string"
          },
          "pluginVersion": {
            "type": [
              "string",
              "null"
            ]
          },
          "requiredCapabilities": {
            "items": {
              "type": "string"
            },
            "type": "array"
          },
          "skillContentHash": {
            "type": [
              "string",
              "null"
            ]
          },
          "status": {
            "$ref": "#/definitions/RuntimeStatus"
          }
        },
        "required": [
          "path",
          "status",
          "requiredCapabilities",
          "missingCapabilities"
        ],
        "type": "object"
      },
      "RuntimeStatus": {
        "enum": [
          "compatible",
          "incompatible",
          "modified",
          "unavailable",
          "unmanaged"
        ],
        "type": "string"
      }
    },
    "properties": {
      "checkedAt": {
        "type": "string"
      },
      "discovery": {
        "$ref": "#/definitions/Discovery"
      },
      "errorCodes": {
        "items": {
          "type": "string"
        },
        "type": "array"
      },
      "installationChecks": {
        "items": {
          "$ref": "#/definitions/InstallationCheck"
        },
        "type": "array"
      },
      "marketplacePath": {
        "type": [
          "string",
          "null"
        ]
      },
      "nativeVersion": {
        "type": [
          "string",
          "null"
        ]
      },
      "outputVersion": {
        "maximum": 2,
        "minimum": 2,
        "type": "integer"
      },
      "project": {
        "type": "string"
      },
      "runtimeCapabilities": {
        "items": {
          "type": "string"
        },
        "type": "array"
      },
      "runtimeChecks": {
        "default": [],
        "items": {
          "$ref": "#/definitions/RuntimeCheck"
        },
        "type": "array"
      },
      "runtimeVersion": {
        "default": null,
        "description": "Installed CLI bundle identity, separate from the native Codex version.",
        "type": [
          "string",
          "null"
        ]
      }
    },
    "required": [
      "outputVersion",
      "checkedAt",
      "project",
      "discovery",
      "runtimeCapabilities",
      "errorCodes"
    ],
    "title": "Response",
    "type": "object"
  },
  "skill-discovery": {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "definitions": {
      "DiscoveryStatus": {
        "enum": [
          "available",
          "ambiguous",
          "disabled",
          "missing",
          "unavailable",
          "selection_changed"
        ],
        "type": "string"
      },
      "Instance": {
        "additionalProperties": false,
        "properties": {
          "enabled": {
            "type": "boolean"
          },
          "name": {
            "type": "string"
          },
          "path": {
            "type": "string"
          }
        },
        "required": [
          "name",
          "path",
          "enabled"
        ],
        "type": "object"
      }
    },
    "properties": {
      "errorCode": {
        "type": [
          "string",
          "null"
        ]
      },
      "instances": {
        "items": {
          "$ref": "#/definitions/Instance"
        },
        "type": "array"
      },
      "parseErrorPaths": {
        "items": {
          "type": "string"
        },
        "maxItems": 32,
        "type": "array"
      },
      "status": {
        "$ref": "#/definitions/DiscoveryStatus"
      }
    },
    "required": [
      "status",
      "instances"
    ],
    "title": "Discovery",
    "type": "object"
  },
  "harness-trial": {
    "$schema": "http://json-schema.org/draft-07/schema#",
    "additionalProperties": false,
    "definitions": {
      "Check": {
        "oneOf": [
          {
            "additionalProperties": false,
            "description": "Exact observed shell invocation. Wombat compares evidence and never runs this string.",
            "properties": {
              "command": {
                "type": "string"
              },
              "id": {
                "type": "string"
              },
              "kind": {
                "const": "command",
                "type": "string"
              }
            },
            "required": [
              "kind",
              "id",
              "command"
            ],
            "type": "object"
          },
          {
            "additionalProperties": false,
            "description": "Exact content of a named output within the isolated workspace.",
            "properties": {
              "equals": {
                "type": "string"
              },
              "id": {
                "type": "string"
              },
              "kind": {
                "const": "file",
                "type": "string"
              },
              "path": {
                "type": "string"
              }
            },
            "required": [
              "kind",
              "id",
              "path",
              "equals"
            ],
            "type": "object"
          }
        ]
      },
      "Input": {
        "additionalProperties": false,
        "properties": {
          "path": {
            "type": "string"
          },
          "sha256": {
            "type": "string"
          }
        },
        "required": [
          "path",
          "sha256"
        ],
        "type": "object"
      },
      "Observation": {
        "additionalProperties": false,
        "properties": {
          "id": {
            "type": "string"
          },
          "passed": {
            "type": "boolean"
          }
        },
        "required": [
          "id",
          "passed"
        ],
        "type": "object"
      },
      "Outcome": {
        "additionalProperties": false,
        "properties": {
          "candidate": {
            "type": "string"
          },
          "model": {
            "type": "string"
          },
          "rationale": {
            "type": "string"
          },
          "report": {
            "type": "string"
          },
          "stages": {
            "items": {
              "$ref": "#/definitions/Stage"
            },
            "type": "array"
          }
        },
        "required": [
          "model",
          "stages",
          "candidate",
          "rationale",
          "report"
        ],
        "type": "object"
      },
      "Phase": {
        "enum": [
          "planned",
          "running",
          "incomplete",
          "complete"
        ],
        "type": "string"
      },
      "Plan": {
        "additionalProperties": false,
        "properties": {
          "checks": {
            "items": {
              "$ref": "#/definitions/Check"
            },
            "type": "array"
          },
          "editorialSessions": {
            "maximum": 255,
            "minimum": 0,
            "type": "integer"
          },
          "executions": {
            "maximum": 255,
            "minimum": 0,
            "type": "integer"
          },
          "globalInstructionSources": {
            "items": {
              "$ref": "#/definitions/Input"
            },
            "type": "array"
          },
          "includeGlobalInstructions": {
            "type": "boolean"
          },
          "inputs": {
            "items": {
              "$ref": "#/definitions/Input"
            },
            "type": "array"
          },
          "originalSha256": {
            "type": "string"
          },
          "project": {
            "type": "string"
          },
          "target": {
            "type": "string"
          },
          "task": {
            "type": "string"
          },
          "turnTimeoutSeconds": {
            "minimum": 0,
            "type": "integer",
            "maximum": 4294967295
          },
          "configurationHost": {
            "type": "string",
            "enum": [
              "codex",
              "claude-code"
            ]
          },
          "executionHost": {
            "type": "string",
            "enum": [
              "codex",
              "claude-code"
            ]
          },
          "hostVersion": {
            "type": "string"
          }
        },
        "required": [
          "project",
          "task",
          "target",
          "originalSha256",
          "inputs",
          "checks",
          "includeGlobalInstructions",
          "globalInstructionSources",
          "executions",
          "editorialSessions",
          "turnTimeoutSeconds",
          "configurationHost",
          "executionHost",
          "hostVersion"
        ],
        "type": "object"
      },
      "Recommendation": {
        "enum": [
          "review_composed",
          "keep_baseline"
        ],
        "type": "string"
      },
      "Stage": {
        "additionalProperties": false,
        "properties": {
          "checks": {
            "items": {
              "$ref": "#/definitions/Observation"
            },
            "type": "array"
          },
          "stage": {
            "type": "string"
          }
        },
        "required": [
          "stage",
          "checks"
        ],
        "type": "object"
      }
    },
    "properties": {
      "directory": {
        "type": "string"
      },
      "failedStage": {
        "type": [
          "string",
          "null"
        ]
      },
      "failure": {
        "type": [
          "string",
          "null"
        ]
      },
      "loaded": {
        "type": "boolean"
      },
      "original": {
        "type": "string"
      },
      "outcome": {
        "anyOf": [
          {
            "$ref": "#/definitions/Outcome"
          },
          {
            "type": "null"
          }
        ]
      },
      "outputVersion": {
        "type": "integer",
        "const": 2
      },
      "phase": {
        "$ref": "#/definitions/Phase"
      },
      "plan": {
        "$ref": "#/definitions/Plan"
      },
      "recommendation": {
        "anyOf": [
          {
            "$ref": "#/definitions/Recommendation"
          },
          {
            "type": "null"
          }
        ]
      },
      "revision": {
        "type": [
          "string",
          "null"
        ]
      },
      "trialId": {
        "type": "string"
      },
      "changeId": {
        "type": "string"
      }
    },
    "required": [
      "outputVersion",
      "trialId",
      "directory",
      "phase",
      "plan",
      "original",
      "loaded"
    ],
    "title": "Response",
    "type": "object"
  }
};
const request = original['agent-request'];
const trial = original['harness-trial'];
const { definitions, $schema, title, ...trialResult } = trial;
export const contracts = {
  ...original,
  'agent-request': { ...request, definitions: {
    ...request.definitions, Request: { oneOf: [...workspaceActions, ...request.definitions.Request.oneOf] },
  } },
  'harness-response': {
    $schema, $comment: 'Wombat result protocol 2',
    oneOf: [
      { $ref: '#/definitions/TrialResult' },
      { $ref: '#/definitions/CheckResult' },
      { $ref: '#/definitions/ChangeResult' },
    ],
    definitions: {
      ...definitions,
      TrialResult: { ...trialResult, properties: { ...trialResult.properties, kind: { type: 'string', const: 'trial' } },
        required: [...trialResult.required, 'kind'] },
      ...workspaceResultDefinitions,
    },
  },
};
