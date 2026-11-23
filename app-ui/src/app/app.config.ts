import { backgroundViewInterceptor } from './services/background-refresh';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, inject, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';

import { AuthSessionService } from './services/auth-session.service';
import { routes } from './app.routes';
import { authExpiryInterceptor } from './services/auth-expiry.interceptor';
import { backendOriginInterceptor } from './services/backend-origin.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideAppInitializer(() => inject(AuthSessionService).initialize()),
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'enabled', anchorScrolling: 'enabled' })),
    provideHttpClient(withInterceptors([backgroundViewInterceptor, backendOriginInterceptor, authExpiryInterceptor])),
  ],
};
