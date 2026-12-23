package com.minishop.orders;

import java.io.IOException;
import java.util.UUID;
import java.util.regex.Pattern;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * Runs for every request, before Spring Security: picks the request ID, returns it in the
 * response, and logs one line per request. Controllers read the ID with @RequestAttribute("requestId").
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE)
public class RequestIdFilter extends OncePerRequestFilter {

	private static final Logger log = LoggerFactory.getLogger(RequestIdFilter.class);

	// Headers are input from outside, so check them like any other input.
	private static final Pattern SAFE_ID = Pattern.compile("^[A-Za-z0-9._-]{1,64}$");

	@Override
	protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
			throws ServletException, IOException {
		String incoming = request.getHeader("X-Request-ID");
		String requestId = (incoming != null && SAFE_ID.matcher(incoming).matches())
				? incoming
				: UUID.randomUUID().toString().replace("-", "");
		request.setAttribute("requestId", requestId);
		response.setHeader("X-Request-ID", requestId);

		long started = System.nanoTime();
		try {
			chain.doFilter(request, response);
		}
		finally {
			if (!request.getRequestURI().equals("/api/orders/health")) { // Docker calls this every 10 seconds
				log.info("request_id={} {} {} -> {} ({} ms)", requestId, request.getMethod(), request.getRequestURI(),
						response.getStatus(), (System.nanoTime() - started) / 1_000_000);
			}
		}
	}
}
