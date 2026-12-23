package com.minishop.orders;

import java.math.BigDecimal;
import java.time.Duration;
import java.util.Map;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;

/**
 * Calls product-service over HTTP. Inside Docker the address is http://product-service:3000:
 * the compose service name works as a host name.
 *
 * Every call passes X-Request-ID on, so product-service logs the same ID as this service.
 */
@Component
public class ProductClient {

	private final RestClient http;
	private final String internalKey;

	public ProductClient(@Value("${app.product-service-url}") String baseUrl,
			@Value("${app.internal-api-key}") String internalKey) {
		// Never wait forever for another service. Each caller waits longer than the service it calls:
		// nginx waits 15 s for us, we wait 5 s for product-service, product-service waits 2 s for user-service.
		// So when user-service is down, product-service can still tell us in time.
		SimpleClientHttpRequestFactory timeouts = new SimpleClientHttpRequestFactory();
		timeouts.setConnectTimeout(Duration.ofSeconds(2));
		timeouts.setReadTimeout(Duration.ofSeconds(5));
		this.http = RestClient.builder().baseUrl(baseUrl).requestFactory(timeouts).build();
		this.internalKey = internalKey;
	}

	/**
	 * Takes stock for an order. This is an internal endpoint, so we prove that the caller is a
	 * trusted service with the shared X-Internal-Key. The user's token is not needed here.
	 */
	public Reservation reserve(long productId, int quantity, String requestId) {
		return http.post()
			.uri("/internal/products/{id}/reserve", productId)
			.header("X-Internal-Key", internalKey)
			.header("X-Request-ID", requestId)
			.body(Map.of("quantity", quantity))
			.retrieve() // 4xx and 5xx answers become exceptions, handled in OrderController
			.body(Reservation.class);
	}

	/**
	 * The trace chain. We forward the user's own token, so product-service can check who the user
	 * is by itself. This is called token propagation.
	 */
	public Map<String, Object> trace(String authorization, String requestId) {
		return http.get()
			.uri("/api/products/trace")
			.header("Authorization", authorization)
			.header("X-Request-ID", requestId)
			.retrieve()
			.body(new ParameterizedTypeReference<>() {});
	}

	/** What product-service answers to a reserve call. */
	public record Reservation(long productId, String name, BigDecimal price, int remainingStock) {
	}

	/** product-service's error body: {"error": "..."} */
	public record ErrorBody(String error) {
	}
}
