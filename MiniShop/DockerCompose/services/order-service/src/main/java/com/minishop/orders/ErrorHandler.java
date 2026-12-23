package com.minishop.orders;

import java.util.Map;

import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.server.ResponseStatusException;

/** Turns errors into the same JSON shape the other services use: {"error": "message"}. */
@RestControllerAdvice
public class ErrorHandler {

	@ExceptionHandler(ResponseStatusException.class)
	ResponseEntity<Map<String, String>> statusError(ResponseStatusException e) {
		return ResponseEntity.status(e.getStatusCode()).body(Map.of("error", String.valueOf(e.getReason())));
	}

	/** The body was not JSON, or broke one of the rules in OrderController.NewOrder. */
	@ExceptionHandler({ MethodArgumentNotValidException.class, HttpMessageNotReadableException.class })
	ResponseEntity<Map<String, String>> badBody(Exception e) {
		return ResponseEntity.badRequest()
			.body(Map.of("error", "Send {\"productId\": a number, \"quantity\": a number from 1 to 100}"));
	}
}
