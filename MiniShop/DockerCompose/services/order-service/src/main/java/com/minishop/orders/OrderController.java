package com.minishop.orders;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicLong;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Positive;

import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClientException;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/orders")
public class OrderController {

	/** One order. Spring turns it into JSON. */
	public record Order(long id, String username, long productId, String productName, int quantity,
			BigDecimal unitPrice, BigDecimal total, Instant createdAt) {
	}

	/** The request body for a new order. @Valid in create() checks these rules, or answers 400. */
	public record NewOrder(@NotNull @Positive Long productId, @NotNull @Min(1) @Max(100) Integer quantity) {
	}

	private final ProductClient products;

	// DEMO ONLY: orders kept in memory. They are gone when the container restarts.
	private final List<Order> orders = new CopyOnWriteArrayList<>();
	private final AtomicLong nextId = new AtomicLong(1);

	public OrderController(ProductClient products) {
		this.products = products;
	}

	@GetMapping("/health")
	public Map<String, String> health() {
		return Map.of("status", "ok", "service", "order-service");
	}

	/** @AuthenticationPrincipal is the token Spring Security already checked: its claims say who the user is. */
	@PostMapping
	@ResponseStatus(HttpStatus.CREATED)
	public Order create(@Valid @RequestBody NewOrder body, @AuthenticationPrincipal Jwt user,
			@RequestAttribute("requestId") String requestId) {
		ProductClient.Reservation reserved;
		try {
			// Service-to-service call: ask product-service to take the stock.
			// The price comes from product-service, never from the browser.
			reserved = products.reserve(body.productId(), body.quantity(), requestId);
		}
		catch (HttpClientErrorException.NotFound e) {
			throw new ResponseStatusException(HttpStatus.NOT_FOUND, "Product not found");
		}
		catch (HttpClientErrorException.Conflict e) {
			ProductClient.ErrorBody error = e.getResponseBodyAs(ProductClient.ErrorBody.class);
			throw new ResponseStatusException(HttpStatus.CONFLICT, error != null ? error.error() : "Not enough stock");
		}
		catch (RestClientException e) {
			// product-service is down, too slow, or refused us. Don't show internal details to the caller.
			throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "product-service is unavailable, try again later");
		}

		BigDecimal total = reserved.price().multiply(BigDecimal.valueOf(body.quantity()));
		Order order = new Order(nextId.getAndIncrement(), user.getSubject(), reserved.productId(), reserved.name(),
				body.quantity(), reserved.price(), total, Instant.now());
		orders.add(order);
		return order;
	}

	/** Only the orders of the user in the token. */
	@GetMapping
	public List<Order> myOrders(@AuthenticationPrincipal Jwt user) {
		return orders.stream().filter(order -> order.username().equals(user.getSubject())).toList();
	}
}
