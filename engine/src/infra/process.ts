import type { ChildProcessWithoutNullStreams } from 'node:child_process';

const stopping = new WeakSet<ChildProcessWithoutNullStreams>();

export function stopProcess(child: ChildProcessWithoutNullStreams): void {
  if (stopping.has(child) || child.pid === undefined) return;
  stopping.add(child);
  const group = process.platform !== 'win32' ? -child.pid : undefined;
  const send = (signal: NodeJS.Signals) => {
    try {
      if (group !== undefined) return process.kill(group, signal);
      if (child.exitCode === null && child.signalCode === null) return child.kill(signal);
    } catch { /* The child or group may have exited while stopping. */ }
    return false;
  };
  if (!send('SIGTERM')) return;

  // POSIX descendants can keep running after the leader has exited or closed its pipes.
  const force = () => {
    clearTimeout(deadline);
    child.off('close', force);
    send('SIGKILL');
  };
  const deadline = setTimeout(force, 1000);
  deadline.unref();
  if (child.stdout.closed && child.stderr.closed) force();
  else child.once('close', force);
}
