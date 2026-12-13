/**
 * Content-Security-Policy construction for the site.
 *
 * The policy is nonce-based: every request gets a fresh random nonce, the
 * middleware forwards the policy on the REQUEST headers (so vinext attaches
 * the nonce to its inline RSC/bootstrap scripts — see its `csp.js`), and the
 * same value is returned on the RESPONSE header (what the browser enforces).
 *
 * Why not hashes: the inline bootstrap payloads (`self.__next_f.push(...)`)
 * embed page-specific data, so their hashes change per response. A hash
 * pipeline would need response-body rewriting, which this architecture has no
 * supported hook for. Nonces are the supported path.
 *
 * Note: a per-request nonce makes each HTML response unique, so vinext
 * correctly bypasses its ISR page cache for nonced documents. That is the
 * documented trade-off of nonce-based CSP; RSC/data requests still cache.
 */

/** 16 random bytes, base64 — vinext rejects nonces with &, >, < or line separators. */
export function generateNonce(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/**
 * Builds the site CSP. `'strict-dynamic'` lets scripts loaded BY a nonced
 * script (module chunks, Turnstile, Cloudflare's beacon) run without being
 * individually nonced in future frameworks; host sources remain for CSP2
 * browsers, which ignore strict-dynamic.
 */
export function buildCsp(nonce: string): string {
  return [
    "default-src 'self'",
    // Nonce replaces 'unsafe-inline'. style-src keeps 'unsafe-inline' because
    // React renders style attributes; style-based injection cannot execute JS.
    `script-src 'nonce-${nonce}' 'strict-dynamic' 'self' https://static.cloudflareinsights.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https:",
    "font-src 'self'",
    "connect-src 'self' https://challenges.cloudflare.com https://cloudflareinsights.com",
    "frame-src https://challenges.cloudflare.com",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

/**
 * Extracts the nonce from a CSP header, matching vinext's own parser
 * (script-src, falling back to default-src). Used by server components that
 * render their own <script> tags (Cloudflare beacon, JSON-LD blocks).
 */
export function nonceFromCsp(csp: string | null | undefined): string | null {
  if (!csp) return null;
  const directives = csp.split(";").map((directive) => directive.trim());
  const directive =
    directives.find((value) => value.startsWith("script-src")) ??
    directives.find((value) => value.startsWith("default-src"));
  if (!directive) return null;
  const nonce = directive
    .split(" ")
    .slice(1)
    .map((source) => source.trim())
    .find((source) => source.startsWith("'nonce-") && source.length > 8 && source.endsWith("'"))
    ?.slice(7, -1);
  return nonce ?? null;
}
