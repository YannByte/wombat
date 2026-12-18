/** Installers install a foreground CLI; no resident process or automatic startup. */
export function installSourceArgs(version: string, baseUrl: string, publicDownload: boolean): string[] {
  if (!publicDownload) return ['--version', version, '--base-url', baseUrl];
  return version.includes('-') ? ['--version', version] : [];
}
