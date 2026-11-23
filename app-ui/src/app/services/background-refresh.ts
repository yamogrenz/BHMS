import { HttpContextToken, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Injector, afterNextRender, inject } from '@angular/core';
import { Observable } from 'rxjs';

export const BACKGROUND_REFRESH = new HttpContextToken<boolean>(() => false);
let refreshing = false;
export function backgroundRefresh<T>(run: () => T): T {
  const previous = refreshing;
  refreshing = true;
  try { return run(); } finally { refreshing = previous; }
}

/** Preserve existing scroll containers through a background render, without competing with user input. */
export function preserveView(): () => void {
  const url = location.href;
  const active = document.activeElement;
  const positions = Array.from(document.querySelectorAll<HTMLElement>('*'))
    .filter(el => (el.scrollTop > 0 || el.scrollLeft > 0) && !el.closest('[role="log"], .support-thread-body, .message-scroll, .team-messages'))
    .map(el => ({el, top:el.scrollTop, left:el.scrollLeft}));
  const x = window.scrollX, y = window.scrollY;
  let changed = false;
  const input = () => { changed = true; cleanup(); };
  const events = ['pointerdown','touchstart','wheel','keydown'] as const;
  const cleanup = () => events.forEach(event => window.removeEventListener(event,input,true));
  events.forEach(event => window.addEventListener(event,input,{capture:true,passive:true,once:true}));
  return () => {
    cleanup();
    if (changed || location.href !== url || document.activeElement !== active) return;
    for (const {el,top,left} of positions) {
      if (el.isConnected) { el.scrollTop = top; el.scrollLeft = left; }
    }
    window.scrollTo({left:x,top:y,behavior:'instant'});
  };
}

export const backgroundViewInterceptor: HttpInterceptorFn = (request, next) => {
  if (request.method !== 'GET' || (!refreshing && !request.context.get(BACKGROUND_REFRESH))) return next(request);
  const injector = inject(Injector);
  return new Observable(subscriber => next(request).subscribe({
    next: event => {
      if (!(event instanceof HttpResponse)) { subscriber.next(event); return; }
      const restore = preserveView();
      backgroundRefresh(() => subscriber.next(event));
      // Unchanged payloads may not schedule an Angular render. Always release the snapshot.
      let done = false;
      const finish = () => { if (!done) { done = true; restore(); render.destroy(); } };
      const render = afterNextRender({write:finish}, {injector});
      requestAnimationFrame(() => requestAnimationFrame(finish));
    },
    error:error => subscriber.error(error), complete:() => subscriber.complete(),
  }));
};
