// Every app has its own copy of this file in src/app/shared/. If you change it, copy it to the other three apps.
import { HttpErrorResponse, HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { tap } from 'rxjs';
import { Session } from './session';

// An interceptor sees every HTTP call the app makes, before it is sent and after the answer arrives.

/** Adds "Authorization: Bearer <token>" to every /api/ call while you are logged in. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const token = inject(Session).token();
  if (token && req.url.startsWith('/api/')) {
    req = req.clone({ setHeaders: { Authorization: `Bearer ${token}` } });
  }
  return next(req);
};

export interface CallRecord {
  time: string;
  method: string;
  url: string;
  tokenSent: boolean;
  status: number;
  requestId: string;
  ms: number;
}

/** The last 15 calls of this app, shown at the bottom of the page. Kept in memory only. */
@Injectable({ providedIn: 'root' })
export class CallLog {
  readonly calls = signal<CallRecord[]>([]);

  add(call: CallRecord): void {
    this.calls.update((list) => [call, ...list].slice(0, 15));
  }
}

/** Records each call's status code and the X-Request-ID header that came back. */
export const callLogInterceptor: HttpInterceptorFn = (req, next) => {
  const log = inject(CallLog);
  const started = performance.now();
  const record = (status: number, requestId: string | null) =>
    log.add({
      time: new Date().toLocaleTimeString(),
      method: req.method,
      url: req.urlWithParams,
      tokenSent: req.headers.has('Authorization'),
      status,
      requestId: requestId ?? '-',
      ms: Math.round(performance.now() - started),
    });

  return next(req).pipe(
    tap({
      next: (event) => {
        if (event instanceof HttpResponse) {
          record(event.status, event.headers.get('X-Request-ID'));
        }
      },
      error: (error: HttpErrorResponse) => record(error.status, error.headers?.get('X-Request-ID') ?? null),
    }),
  );
};
