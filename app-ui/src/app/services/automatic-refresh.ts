import { backgroundRefresh } from './background-refresh';
/** Refresh visible pages periodically and immediately after returning or reconnecting. */
export function automaticRefresh(refresh: () => void, intervalMs = 5_000): () => void {
  let active = true;
  const update = () => { if (active && document.visibilityState === 'visible') backgroundRefresh(refresh); };
  const timer = setInterval(update, intervalMs);
  document.addEventListener('visibilitychange', update);
  window.addEventListener('focus', update);
  window.addEventListener('online', update);
  return () => {
    active = false;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', update);
    window.removeEventListener('focus', update);
    window.removeEventListener('online', update);
  };
}
