# Install and update Wombat

[中文](installation.md) | English

Wombat `v1.0.0-alpha.5` supports macOS arm64/x64, Linux glibc arm64/x64, and Windows x64. Installation includes everything needed to run Wombat. No development tools or API key are required.

## Install the CLI

To install the Alpha preview, use the [quick start command for your platform](../../README.md#quick-start). Keep the version number in the command. Without it, the installer looks for a stable release.

Open a new terminal and run `wombat --version` to verify the version. If the command is missing, check that PATH includes the `bin` directory under your installation prefix. Run `wombat check` in your project directory. Static checks require no Agent installation or model calls.

Run `wombat system doctor --json` to check the installation. This command checks only the CLI installation, PATH and runtime. Exit code 0 means success, 2 means a warning and 1 means failure. Follow the repair instructions and repeat the check.

## Update

CLI updates preserve your existing Agent configuration and plugins. Remove `--plugin` and `--plugin-only` from older installer commands, or `-Plugin` and `-PluginOnly` in PowerShell.

Replace `VERSION` with the target preview version. Check for the update first.

```sh
wombat system update --check --version VERSION
```

After you confirm the version, install the update.

```sh
wombat system update --version VERSION
```

## Install a specific version

Pre-release versions require an explicit version. On macOS or Linux, add `--version VERSION`; on Windows, add `-Version VERSION`. Pre-releases do not replace the latest stable release.

To use a different installation directory, add `--prefix PATH` on macOS or Linux, or `-Prefix PATH` on Windows.
