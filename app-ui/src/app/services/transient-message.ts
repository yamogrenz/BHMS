import { DestroyRef, WritableSignal, inject, signal } from '@angular/core';

export const NOTIFICATION_DURATION_MS = 10_000;

/** A writable message signal whose latest non-empty message expires after ten seconds. */
export function transientMessage(): WritableSignal<string> {
  const owner = inject(DestroyRef);
  const message = signal('');
  const write = message.set;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancelTimer = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; };
  // Keep existing signal reads and X-button writes; every new message (including
  // repeated text) gets its own full lifetime without an old timer clearing it.
  message.set = value => {
    cancelTimer();
    if (owner.destroyed) return;
    write(value);
    if (value) timer = setTimeout(() => { timer = undefined; write(''); }, NOTIFICATION_DURATION_MS);
  };
  message.update = updater => message.set(updater(message()));
  owner.onDestroy(cancelTimer);
  return message;
}
