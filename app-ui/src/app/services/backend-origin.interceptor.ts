import { HttpInterceptorFn } from '@angular/common/http';

// In production /api is reverse-proxied on the frontend's HTTPS origin.
export function backendUrl(url: string, location: Pick<Location, 'hostname' | 'origin'>): string {
  if (['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return url;
  try {
    const parsed = new URL(url);
    if (parsed.origin === 'http://localhost:5000' && (parsed.pathname.startsWith('/api/') || parsed.pathname.startsWith('/uploads/'))) return `${location.origin}${parsed.pathname}${parsed.search}`;
  } catch { /* Relative and third-party requests remain unchanged. */ }
  return url;
}
export const backendOriginInterceptor: HttpInterceptorFn = (request, next) => {
  const url = backendUrl(request.url, window.location);
  const parsed=new URL(url,window.location.origin);
  const backend=[window.location.origin,'http://localhost:5000'].includes(parsed.origin) && (parsed.pathname.startsWith('/api/')||parsed.pathname.startsWith('/uploads/'));
  return next(backend ? request.clone({url,withCredentials:true,setHeaders:{'X-KALIrent-Session':'1'}}) : (url===request.url?request:request.clone({url})));
};
