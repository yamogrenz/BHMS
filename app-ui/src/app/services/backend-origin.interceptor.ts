import { HttpInterceptorFn } from '@angular/common/http';

// In production /api is reverse-proxied on the frontend's HTTPS origin.
export function backendUrl(url: string, location: Pick<Location, 'hostname' | 'origin'>): string {
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return url;
  try {
    const parsed = new URL(url);
    if (parsed.origin === 'http://localhost:5000' && parsed.pathname.startsWith('/api/')) return `${location.origin}${parsed.pathname}${parsed.search}`;
  } catch { /* Relative and third-party requests remain unchanged. */ }
  return url;
}
export const backendOriginInterceptor: HttpInterceptorFn = (request, next) => {
  const url = backendUrl(request.url, window.location);
  return next(url === request.url ? request : request.clone({ url }));
};
