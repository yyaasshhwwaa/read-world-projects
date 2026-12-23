package com.minishop.orders;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.boot.SpringBootVersion;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

/**
 * First stop of the trace chain: order-service (Java) -> product-service (Node.js) -> user-service (Python).
 * Each service reports the headers it received and passes the token and request ID on.
 */
@RestController
public class TraceController {

	private static final Set<String> SECRET_HEADERS = Set.of("authorization", "x-internal-key", "cookie");

	private final ProductClient products;

	public TraceController(ProductClient products) {
		this.products = products;
	}

	@GetMapping("/api/orders/trace")
	public Map<String, Object> trace(HttpServletRequest request, @AuthenticationPrincipal Jwt user,
			@RequestHeader("Authorization") String authorization, @RequestAttribute("requestId") String requestId) {
		Map<String, Object> hop = new LinkedHashMap<>();
		hop.put("service", "order-service");
		hop.put("runtime", "Java " + System.getProperty("java.version") + " / Spring Boot " + SpringBootVersion.getVersion());
		hop.put("requestId", requestId);
		hop.put("caller", Map.of("username", user.getSubject(),
				"role", Objects.requireNonNullElse(user.getClaimAsString("role"), "none")));
		hop.put("headersReceived", headersOf(request));
		try {
			hop.put("downstream", products.trace(authorization, requestId));
		}
		catch (RestClientResponseException e) {
			hop.put("downstream", Map.of("service", "product-service", "error", "answered HTTP " + e.getStatusCode().value()));
		}
		catch (RestClientException e) {
			hop.put("downstream", Map.of("service", "product-service",
					"error", "unreachable (" + e.getMostSpecificCause().getClass().getSimpleName() + ")"));
		}
		return hop;
	}

	/** All request headers, with secret values cut short. */
	private static Map<String, String> headersOf(HttpServletRequest request) {
		Map<String, String> headers = new LinkedHashMap<>();
		for (String name : Collections.list(request.getHeaderNames())) {
			String lower = name.toLowerCase(Locale.ROOT);
			String value = request.getHeader(name);
			headers.put(lower, SECRET_HEADERS.contains(lower)
					? value.substring(0, Math.min(20, value.length())) + "...(hidden)"
					: value);
		}
		return headers;
	}
}
