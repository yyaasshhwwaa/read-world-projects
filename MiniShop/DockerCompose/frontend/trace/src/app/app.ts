import { JsonPipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Api } from './shared/api';
import { CallLogTable } from './shared/call-log';
import { Nav } from './shared/nav';
import { Session, loginUrl } from './shared/session';

/** One stop of the trace chain. Each service puts the next service's answer in "downstream". */
interface Hop {
  service: string;
  runtime?: string;
  requestId?: string;
  headersReceived?: Record<string, string>;
  downstream?: Hop | null;
  error?: string;
}

/** The trace app, served at /trace/. One request goes through order-service, product-service and user-service. */
@Component({
  selector: 'app-root',
  imports: [Nav, CallLogTable, JsonPipe],
  templateUrl: './app.html',
})
export class App {
  protected readonly session = inject(Session);
  private readonly api = inject(Api);

  protected readonly trace = signal<Hop | null>(null);
  protected readonly loginUrl = loginUrl('trace');

  /** The answer is nested, stop inside stop. Turn it into a flat list for the table. */
  protected readonly hops = computed(() => {
    const list: Hop[] = [];
    for (let hop = this.trace(); hop; hop = hop.downstream ?? null) {
      list.push(hop);
    }
    return list;
  });

  async runTrace() {
    const result = await this.api.get<Hop>('/api/orders/trace');
    if (result) {
      this.trace.set(result);
      this.api.show('Trace done: one request went through nginx, Java, Node.js and Python');
    }
  }
}
