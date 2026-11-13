import { credentialIdentity, sameCredentials } from './session-identity';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Directive, ElementRef, computed, effect, inject, untracked } from '@angular/core';
import { AuthSessionService } from './auth-session.service';
import { backendUrl } from './backend-origin.interceptor';
@Directive({ selector: '[appProtectedImages]', standalone: true })
export class ProtectedImagesDirective {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly http = inject(HttpClient, { optional: true });
  private readonly session = inject(AuthSessionService);
  private readonly credential = computed(() => credentialIdentity(this.session.token()));
  constructor() {
    effect((onCleanup) => {
      this.credential();
      const token = untracked(() => this.session.token());
      if (!token || !this.http) return;
      let active = true;
      const urls = new Map<string, string>(),
        pending = new Set<string>();
      const load = (img: HTMLImageElement) => {
        const source = img.getAttribute('src') || '';
        let url: URL;
        try {
          url = new URL(source, location.origin);
        } catch {
          return;
        }
        if (
          ![location.origin, 'http://localhost:5000'].includes(url.origin) ||
          !url.pathname.startsWith('/uploads/') ||
          // Profile photos are public; pending owners cannot use private download APIs.
          url.pathname.startsWith('/uploads/profile/')
        )
          return;
        const request = backendUrl(
          url.origin === location.origin
            ? 'http://localhost:5000' + url.pathname + url.search
            : url.href,
          location,
        );
        img.dataset['protectedSource'] = request;
        if (urls.has(request)) {
          img.src = urls.get(request)!;
          return;
        }
        // Avoid an unauthenticated image request racing the authorized download.
        img.removeAttribute('src');
        if (pending.has(request)) return;
        pending.add(request);
        this.http!.get(request, {
          headers: new HttpHeaders({ Authorization: 'Bearer ' + token }),
          responseType: 'blob',
        }).subscribe({
          next: (blob) => {
            pending.delete(request);
            if (!active) return;
            const object = URL.createObjectURL(blob);
            urls.set(request, object);
            this.host.nativeElement.querySelectorAll<HTMLImageElement>('img').forEach((photo) => {
              if (photo.dataset['protectedSource'] === request && !photo.getAttribute('src'))
                photo.src = object;
            });
          },
          error: () => {
            pending.delete(request);
            if (active)
              this.host.nativeElement.querySelectorAll<HTMLImageElement>('img').forEach((photo) => {
                if (photo.dataset['protectedSource'] === request && !photo.getAttribute('src'))
                  photo.dispatchEvent(new Event('error'));
              });
          },
        });
      };
      const guardNativeError = (event: Event) => {
        const photo = event.target;
        if (
          photo instanceof HTMLImageElement &&
          !photo.getAttribute('src') &&
          photo.dataset['protectedSource'] &&
          pending.has(photo.dataset['protectedSource'])
        )
          event.stopImmediatePropagation();
      };
      this.host.nativeElement.addEventListener('error', guardNativeError, true);
      const scan = () =>
        this.host.nativeElement.querySelectorAll<HTMLImageElement>('img[src]').forEach(load);
      const observer = new MutationObserver(scan);
      observer.observe(this.host.nativeElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['src'],
      });
      scan();
      onCleanup(() => {
        active = false;
        observer.disconnect();
        this.host.nativeElement.removeEventListener('error', guardNativeError, true);
        urls.forEach((url) => URL.revokeObjectURL(url));
      });
    });
  }
}
