import { Component, inject, signal } from '@angular/core';
import { Api } from './shared/api';
import { CallLogTable } from './shared/call-log';
import { Nav } from './shared/nav';
import { Session, loginUrl } from './shared/session';

interface Product {
  id: number;
  name: string;
  price: number;
  stock: number;
}

interface Order {
  id: number;
  productName: string;
  total: number;
}

/** The products app, served at /products/. Talks to product-service (Node.js), and to order-service (Java) to buy. */
@Component({
  selector: 'app-root',
  imports: [Nav, CallLogTable],
  templateUrl: './app.html',
})
export class App {
  protected readonly session = inject(Session);
  private readonly api = inject(Api);

  protected readonly products = signal<Product[]>([]);
  protected readonly lastOrder = signal<Order | null>(null);
  protected readonly loginUrl = loginUrl('products');

  constructor() {
    this.loadProducts();
  }

  async loadProducts() {
    const result = await this.api.get<Product[]>('/api/products');
    if (result) {
      this.products.set(result);
    }
  }

  /** Calls order-service (Java). order-service then calls product-service to take the stock. */
  async buy(product: Product) {
    const order = await this.api.post<Order>('/api/orders', { productId: product.id, quantity: 1 });
    if (order) {
      this.lastOrder.set(order);
      this.api.show(`Order ${order.id} placed: ${order.productName}, total ${order.total.toFixed(2)}`);
      this.loadProducts(); // the stock went down
    }
  }

  async addProduct(name: string, price: string, stock: string) {
    const product = await this.api.post<Product>('/api/products', {
      name,
      price: Number(price),
      stock: Number(stock),
    });
    if (product) {
      this.api.show(`Product ${product.id} added: ${product.name}`);
      this.loadProducts();
    }
  }
}
