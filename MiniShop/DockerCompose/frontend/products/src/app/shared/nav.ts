// Every app has its own copy of this file in src/app/shared/. If you change it, copy it to the other three apps.
import { Component, inject, input } from '@angular/core';
import { Api } from './api';
import { Session } from './session';

/**
 * The bar at the top of every page, and the message line under it.
 *
 * The links are plain <a href> links, not Angular router links: each one makes the browser load
 * a different app, with its own index.html and JavaScript bundle.
 */
@Component({
  selector: 'shop-nav',
  template: `
    <nav>
      <b>minishop</b>
      @for (page of pages; track page.app) {
        <a [href]="'/' + page.app + '/'" [class.active]="page.app === app()">{{ page.label }}</a>
      }
      <span class="who">
        @if (session.claims(); as user) {
          {{ user.name }} ({{ user.role }})
          <button (click)="logout()">Log out</button>
        } @else {
          Not logged in
        }
      </span>
    </nav>
    <p class="hint">
      You are in the <b>{{ app() }}</b> Angular app. The gateway fetched its
      <code>/{{ app() }}/index.html</code> from the <code>{{ app() }}-web</code> container.
      The links above load a different app.
    </p>
    @if (api.message()) {
      <p class="message" [class.error]="api.isError()">{{ api.message() }}</p>
    }
  `,
})
export class Nav {
  /** Which app this is: login, products, orders or trace. */
  readonly app = input.required<string>();

  protected readonly session = inject(Session);
  protected readonly api = inject(Api);

  protected readonly pages = [
    { app: 'login', label: 'Login' },
    { app: 'products', label: 'Products' },
    { app: 'orders', label: 'Orders' },
    { app: 'trace', label: 'Trace' },
  ];

  logout(): void {
    this.session.set(null);
    location.href = '/login/';
  }
}
