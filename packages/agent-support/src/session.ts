import { EventEmitter, on } from 'node:events';
import { CoreError } from '@wombat/runtime/contracts';

// The adapter owns its protocol. Share only single-use dispatch, the event
// channel, and the guarantee that closing waits for the child to settle.
export function singleSession<T>(parent: AbortSignal) {
  if (parent.aborted) throw new CoreError('CANCELLED', 'Session cancelled.');
  const controller = new AbortController();
  const signal = AbortSignal.any([parent, controller.signal]);
  const stream = new EventEmitter<{ item: [T]; end: [] }>();
  let used = false,
    closed = false;
  let pending: Promise<void> | undefined;
  async function close() {
    if (!closed) {
      closed = true;
      parent.removeEventListener('abort', stop);
      controller.abort();
      stream.emit('end');
    }
    await pending;
  }
  const stop = () => {
    void close();
  };
  parent.addEventListener('abort', stop, { once: true });
  async function* events() {
    if (closed) return;
    for await (const [event] of on(stream, 'item', { close: ['end'] })) yield event as T;
  }
  function start() {
    if (used || closed || signal.aborted)
      throw new CoreError('CHANGE_CONFLICT', 'Cannot reuse or send to a closed session.');
    used = true;
  }
  function track<R>(run: Promise<R>) {
    pending = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
  return {
    signal,
    close,
    events,
    start,
    track,
    emit: (event: T) => {
      if (!closed) stream.emit('item', event);
    },
  };
}
