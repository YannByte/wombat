# Decision Note: the CLI plugin and ownership of interface copy

[中文](2026-12-22-cli-plugin.md) | English

Status: implemented

## Problem

The former `apps/cli/` selected built-in plugins, parsed commands, organized results and generated next steps. The Chinese and English dictionaries lived in `protocol/`. Some business code also produced messages. A product editor could have to search all three locations to change one diagnostic message. A future TUI or web interface could show the same finding as the CLI. Commands, shortcuts and buttons each need different instructions.

## Decision

Keep [CLI-only distribution](../../proposed/architecture/2026-12-17-cli-only.en.md). Users, scripts and Agents still invoke `wombat`. The application host and the built-in interface plugin ship together under one version. The previous entry and forwarding paths are gone. This decision excludes a TUI, a web interface, remote access, a plugin marketplace and dynamic loading.

The later [official Skill proposal](../../proposed/architecture/2026-12-22-agent-skill-delivery.en.md) changes distribution. [Host Native](../../proposed/architecture/2026-12-22-host-native.en.md) and the [separate CLI proposal](../../proposed/architecture/2026-12-22-native-cli.en.md) add a separate host entry and preserve this plugin’s user CLI responsibilities.

### Startup and execution

| Owner | Responsibility |
|---|---|
| Application host `packages/wombat/` | Own the trusted list of built-in plugins. Start the CLI with arguments, I/O streams, a cancellation signal and an interface to invoke operations. Select implementations for each operation and let Runtime compose them. Release the scope on exit and set the process exit code. |
| Interface plugin `plugins/interfaces/cli/` | Register named commands, parse arguments, show local help and map requests to the [operation contract](../../proposed/architecture/2026-12-13-host-operations.en.md). Produce text or structured output from the same result. Write progress to stderr and return an exit code. |
| Runtime and business plugins | Runtime checks bindings and manages calls, cancellation and cleanup. Business plugins check scope, permissions and versions. They store evidence and return facts, references, available actions and unmet conditions. |

The host uses the existing [Cordis composition mechanism](../../proposed/architecture/2026-12-13-cordis-host-plugins.en.md) through Runtime. Only the interface plugin’s `src/plugin.ts` registers that plugin. Help and argument errors start no business services. The CLI can invoke only declared operations through the injected interface. It cannot access the plugin list, read business storage or call concrete implementations directly. Tests can still invoke business operations without the CLI. If the packaged entry has no interface plugin, it must report the error and exit.

This moves component selection from [plugin responsibilities](../../proposed/architecture/2026-12-13-plugin-responsibilities.en.md) and the built-in list from [plugin packages](../../proposed/architecture/2026-12-19-plugin-packages.en.md) to the application host. Existing package boundaries, composition on demand and execution permissions still apply. Exclude the interface and dictionaries from business run fingerprints.

### Each interface owns its copy

Product editors maintain paired `zh.ts` and `en.ts` files under `plugins/interfaces/cli/src/copy/<feature>/`. For example, edit the templates in `diagnose/` to reword diagnostic conclusions and recovery instructions. Put common messages in `common/`. Give each message a stable key that describes its meaning. Use named parameters and express a complete idea. Preview both languages with synthetic results and the actual CLI renderer. Submit changes for normal code review.

Command help, diagnostic summaries and error messages use the interface dictionary. Human-readable explanations in JSON can change with the language. Programs must read structured fields to determine status and must never parse the copy.

The CLI’s `src/render/` controls order, detail and layout. Its `src/commands/` owns command syntax, argument quoting and next commands. Templates can explain actions. They cannot build executable commands, decide eligibility or describe an unknown outcome as a failure. Business plugins describe facts with stable types and parameters. They store no translation keys or interface instructions. Apply privacy rules to source text, model output and evidence. Insert them as data and never interpret them as templates. Business plugins retain control of model prompts because these affect execution.

For example, when a recheck needs renewed permission to read history, the operation returns `HISTORY_REQUIRED`, the project, the Agent and supported evidence sources. The CLI explains why permission is necessary. It retains `--project` and `--agent` in the suggested command. If the Agent supports only specific records, the CLI prompts for `--source-ref`. Showing the suggestion reads no history. Text and JSON next steps have the same scope.

This decision replaces only dictionary ownership in the [shared language decision](2026-09-30-localization.en.md). Keep language selection, typed interpolation and switching independent of the dictionary in `plugins/interfaces/cli/src/language.ts`. Each interface supplies its dictionary and uses the shared [terminology](../../../i18n/terminology.md) and bilingual checks. Document pairing stays unchanged. Future interfaces choose their own wording and interactions.

See [package ownership](2026-12-22-package-ownership.en.md) for the host path and the local language module.

## Alternatives considered

- Keeping composition in the CLI saves a package. A new interface would depend on the CLI or duplicate the logic that selects implementations.
- A separate Presentation plugin could share entire summaries but would need different instructions for commands, shortcuts and buttons. Local copy adds translation work and lets each interface change the order and instructions independently.

## Impact and verification

[Host tests](../../../../packages/wombat/tests/frontend.test.ts) substitute another interface and compare read-only references. They check missing capabilities, dispatch and cleanup after interruption. The installed CLI still accepts named commands only. Apply and undo require separate authorization.

[Presentation tests](../../../../plugins/interfaces/cli/tests/presentation.test.ts) compare the evidence and next actions in both languages. The [copy workflow](../../../i18n/product.en.md) checks keys and parameters and previews synthetic results. Changing a template must preserve operation identifiers, error codes, business fingerprints and resume eligibility.

[Diagnosis tests](../../../../tests/e2e/diagnosis.test.ts) cover pagination, rechecks and follow-up commands across projects. Keep the project, applicable Agent and references in text and JSON. Verify shell quoting with spaces, single quotes and Chinese characters. A previous grant never authorizes a new history read.
