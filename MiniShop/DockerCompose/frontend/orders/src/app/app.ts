import { DatePipe } from '@angular/common';
import { Component, inject, signal } from '@angular/core';
import { Api } from './shared/api';
import { CallLogTable } from './shared/call-log';
import { Nav } from './shared/nav';
import { Session, loginUrl } from './shared/session';

interface Order {
  id: number;
  productName: string;
  quantity: number;
  total: number;
  createdAt: string;
}

/** The orders app, served at /orders/. Talks to order-service (Java). */
@Component({
  selector: 'app-root',
  imports: [Nav, CallLogTable, DatePipe],
  templateUrl: './app.html',
})
export class App {
  protected readonly session = inject(Session);
  private readonly api = inject(Api);

  protected readonly orders = signal<Order[]>([]);
  protected readonly loaded = signal(false);
  protected readonly loginUrl = loginUrl('orders');

  constructor() {
    if (this.session.token()) {
      this.loadOrders();
    }
  }

  async loadOrders() {
    const result = await this.api.get<Order[]>('/api/orders');
    if (result) {
      this.orders.set(result);
    }
    this.loaded.set(true);
  }
}
