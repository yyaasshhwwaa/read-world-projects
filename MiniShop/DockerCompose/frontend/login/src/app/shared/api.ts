// Every app has its own copy of this file in src/app/shared/. If you change it, copy it to the other three apps.
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { Observable, firstValueFrom } from 'rxjs';

/**
 * How every page calls the backend.
 *
 * The URLs are relative (/api/...), so the browser sends them to nginx, the same server the page
 * came from. Same server means no CORS setup is needed. On an error, the status code and the
 * service's {"error": ...} message appear at the top of the page.
 */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);

  readonly message = signal('');
  readonly isError = signal(false);

  get<T>(url: string): Promise<T | null> {
    return this.run(this.http.get<T>(url));
  }

  post<T>(url: string, body: unknown): Promise<T | null> {
    return this.run(this.http.post<T>(url, body));
  }

  show(text: string, isError = false): void {
    this.message.set(text);
    this.isError.set(isError);
  }

  private async run<T>(request: Observable<T>): Promise<T | null> {
    try {
      return await firstValueFrom(request);
    } catch (e) {
      const error = e as HttpErrorResponse;
      const detail = error.error?.error ?? (error.status === 0 ? 'no answer from the server' : error.message);
      this.show(`HTTP ${error.status}: ${detail}`, true);
      return null;
    }
  }
}
