package com.minishop.orders;

import java.nio.charset.StandardCharsets;

import javax.crypto.SecretKey;
import javax.crypto.spec.SecretKeySpec;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.JwtValidators;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.server.resource.InvalidBearerTokenException;
import org.springframework.security.oauth2.server.resource.web.BearerTokenAuthenticationEntryPoint;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.SecurityFilterChain;

/** Who may call what. Spring Security checks this before any controller runs. */
@Configuration
public class SecurityConfig {

	@Bean
	SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
		http
			// No cookies and no sessions: every request brings its own token,
			// so there is no session to steal and CSRF protection isn't needed.
			.csrf(csrf -> csrf.disable())
			.sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
			.authorizeHttpRequests(auth -> auth
				.requestMatchers("/api/orders/health", "/error").permitAll()
				.anyRequest().authenticated())
			// Check "Authorization: Bearer <JWT>" on every other request, with the JwtDecoder below.
			.oauth2ResourceServer(oauth2 -> oauth2
				.jwt(Customizer.withDefaults())
				.authenticationEntryPoint(jsonUnauthorized()))
			.exceptionHandling(errors -> errors.authenticationEntryPoint(jsonUnauthorized()));
		return http.build();
	}

	/** Checks tokens with the same secret and issuer that user-service uses to sign them. */
	@Bean
	JwtDecoder jwtDecoder(@Value("${app.jwt-secret}") String secret) {
		SecretKey key = new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256");
		NimbusJwtDecoder decoder = NimbusJwtDecoder.withSecretKey(key).macAlgorithm(MacAlgorithm.HS256).build();
		// Rejects expired tokens and tokens that were not issued by user-service.
		decoder.setJwtValidator(JwtValidators.createDefaultWithIssuer("user-service"));
		return decoder;
	}

	/**
	 * The 401 answer. Spring's standard one sets the status and a WWW-Authenticate header with the
	 * reason. We keep that, and add a JSON body like the Python and Node.js services send.
	 */
	private static AuthenticationEntryPoint jsonUnauthorized() {
		BearerTokenAuthenticationEntryPoint standard = new BearerTokenAuthenticationEntryPoint();
		return (request, response, exception) -> {
			standard.commence(request, response, exception);
			String message;
			if (!(exception instanceof InvalidBearerTokenException)) {
				message = "Missing header: Authorization: Bearer <token>";
			}
			else if (exception.getMessage() != null && exception.getMessage().contains("expired")) {
				message = "Token has expired";
			}
			else {
				message = "Invalid token";
			}
			response.setContentType("application/json");
			response.getWriter().write("{\"error\":\"" + message + "\"}");
		};
	}
}
