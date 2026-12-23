package com.minishop.orders;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * order-service (Java, Spring Boot).
 *
 * Endpoints, all under /api/orders:
 *   GET  /health   liveness check, no login needed
 *   POST /         place an order {"productId", "quantity"}. Calls product-service to take the stock.
 *   GET  /         my orders
 *   GET  /trace    headers received, then calls product-service, which calls user-service
 * Everything except /health needs "Authorization: Bearer <token>" (see SecurityConfig).
 */
@SpringBootApplication
public class OrderServiceApplication {

	public static void main(String[] args) {
		SpringApplication.run(OrderServiceApplication.class, args);
	}
}
