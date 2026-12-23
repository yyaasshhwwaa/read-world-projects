// Every app has its own copy of this file in src/app/shared/. If you change it, copy it to the other three apps.
import { Injectable, computed, signal } from '@angular/core';

/** What a token's middle part (the payload) contains. */
export interface TokenClaims {
  sub: string;
  name: string;
  role: string;
  iss: string;
  iat: number;
  exp: number;
}

/**
 * The login token, kept in sessionStorage.
 *
 * The four apps are separate programs, so they share no memory. They share the token only because
 * they all run on the same origin (http://localhost), and pages of one origin in one browser tab
 * share sessionStorage. Closing the tab removes it.
 * (Any script on the page can read sessionStorage. Real sites often prefer an HttpOnly cookie.)
 */
@Injectable({ providedIn: 'root' })
export class Session {
  readonly token = signal<string | null>(sessionStorage.getItem('token'));

  /** The token's payload, decoded. A JWT is signed, not encrypted: anyone holding it can read this part. */
  readonly claims = computed(() => {
    const token = this.token();
    return token ? decodePayload(token) : null;
  });

  set(token: string | null): void {
    if (token) {
      sessionStorage.setItem('token', token);
    } else {
      sessionStorage.removeItem('token');
    }
    this.token.set(token);
  }
}

/** The login page's address, with a note of which app to come back to afterwards. */
export function loginUrl(returnToApp: string): string {
  return `/login/?next=/${returnToApp}/`;
}

function decodePayload(token: string): TokenClaims | null {
  try {
    // header.payload.signature, each part base64url-encoded
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(atob(payload)) as TokenClaims;
  } catch {
    return null;
  }
}
