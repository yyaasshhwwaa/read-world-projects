import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { authInterceptor, callLogInterceptor } from './shared/interceptors';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // HttpClient with our two interceptors. Order matters: the token is added first, then the call is logged.
    provideHttpClient(withInterceptors([authInterceptor, callLogInterceptor])),
  ],
};
