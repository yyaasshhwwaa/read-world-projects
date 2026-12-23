import { JsonPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Api } from './shared/api';
import { CallLogTable } from './shared/call-log';
import { Nav } from './shared/nav';
import { Session } from './shared/session';

interface Me {
  username: string;
  name: string;
  role: string;
}

/** The login app, served at /login/. Talks to user-service (Python). */
@Component({
  selector: 'app-root',
  imports: [Nav, CallLogTable, JsonPipe],
  templateUrl: './app.html',
})
export class App {
  protected readonly session = inject(Session);
  private readonly api = inject(Api);

  protected readonly me = signal<Me | null>(null);

  /** The token split at the dots: header, payload, signature. */
  protected readonly tokenParts = computed(() => this.session.token()?.split('.') ?? []);

  async login(username: string, password: string) {
    const result = await this.api.post<{ accessToken: string }>('/api/users/login', { username, password });
    if (!result) {
      return;
    }
    this.session.set(result.accessToken);

    // Did another page send you here ("log in first")? Then go back there. Only our own pages are
    // accepted, so a crafted link can't use this page to send you to another website.
    const next = new URLSearchParams(location.search).get('next');
    if (next && /^\/(products|orders|trace)\/$/.test(next)) {
      location.href = next;
      return;
    }
    this.api.show(`Logged in as ${username}`);
  }

  /** Asks user-service to check the token and say whose it is. */
  async whoAmI() {
    this.me.set(await this.api.get<Me>('/api/users/me'));
  }
}
