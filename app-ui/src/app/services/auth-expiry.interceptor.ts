import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { AuthSessionService } from './auth-session.service';

export const authExpiryInterceptor: HttpInterceptorFn = (request, next) => {
  const url = new URL(request.url, window.location.origin);
  const backend = (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) &&
    [window.location.origin, 'http://localhost:5000'].includes(url.origin);
  const authorization = request.headers.get('Authorization');
  if (!backend || !authorization?.startsWith('Bearer ')) return next(request);
  const session = inject(AuthSessionService), router = inject(Router);
  const expected = authorization.slice(7);
  const send = (token: string) => next(request.clone({ setHeaders: { Authorization: 'Bearer ' + token } })).pipe(
    catchError(error => {
      if (error instanceof HttpErrorResponse && error.status === 401 && session.sameSession(token)) {
        // A token can expire in transit. Retry only an authentication rejection,
        // once, after renewal; never replay a write following a network failure.
        if (session.needsRenewal(token)) return from(session.refreshSession()).pipe(
          switchMap(fresh => next(request.clone({ setHeaders: { Authorization: 'Bearer ' + fresh } }))),
          catchError(retryError => {
            if (retryError instanceof HttpErrorResponse && retryError.status === 401 && session.sameSession(token)) session.expireSession(token);
            return throwError(() => retryError);
          }),
        );
        session.expireSession(token);
      }
      if (error instanceof HttpErrorResponse && error.status === 403 && error.error?.code === 'OWNER_ONBOARDING_REQUIRED' && session.sameSession(token))
        void router.navigateByUrl('/owner-onboarding', { replaceUrl: true });
      return throwError(() => error);
    }),
  );
  if (!session.sameSession(expected)) return next(request);
  return session.needsRenewal() ? from(session.validToken()).pipe(switchMap(send)) : send(session.token());
};
