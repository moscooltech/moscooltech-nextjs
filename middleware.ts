import { NextResponse, type NextRequest } from "next/server";
import { buildCsp, generateNonce } from "@/lib/csp";

/**
 * Global security middleware.
 *
 * 1. Security headers on every Worker-served response. (Static assets bypass
 *    the Worker entirely — they get the same baseline from `public/_headers`.)
 * 2. A fresh CSP nonce per request. The policy travels on the REQUEST headers
 *    so vinext can attach the nonce to its inline RSC/bootstrap scripts
 *    (framework-supported), and on the RESPONSE header for the browser.
 *    `'unsafe-inline'` is deliberately absent from script-src.
 * 3. Cross-site request protection for the public form endpoints: a browser
 *    form POST from another origin is the classic CSRF vector. Cron is
 *    exempt because it authenticates with `x-cron-secret` and has no origin.
 */

const BASE_SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "x-frame-options": "DENY",
  "strict-transport-security": "max-age=31536000; includeSubDomains",
};

/** Form endpoints that must be same-origin POSTs. */
const FORM_ENDPOINTS = ["/api/contact", "/api/feedback"];

function applySecurityHeaders(headers: Headers, nonce: string): Headers {
  for (const [name, value] of Object.entries(BASE_SECURITY_HEADERS)) headers.set(name, value);
  headers.set("content-security-policy", buildCsp(nonce));
  return headers;
}

function hostOf(value: string | null): string | null {
  if (!value) return null;
  try {
    return new URL(value).host;
  } catch {
    return null;
  }
}

export function middleware(request: NextRequest) {
  // Force HTTPS. Cloudflare fronts this Worker and tells us the visitor's
  // scheme via x-forwarded-proto; a plain 308 preserves method and body.
  // (Local dev has no such header, so this never runs there.)
  if (request.headers.get("x-forwarded-proto") === "http") {
    const httpsUrl = request.nextUrl.clone();
    httpsUrl.protocol = "https:";
    httpsUrl.port = "";
    return NextResponse.redirect(httpsUrl, 308);
  }

  // One nonce per request — never reused across responses.
  const nonce = generateNonce();

  // Same-origin enforcement for the lead/feedback forms.
  if (
    request.method === "POST" &&
    FORM_ENDPOINTS.some((endpoint) => request.nextUrl.pathname === endpoint)
  ) {
    const originHost = hostOf(request.headers.get("origin")) ?? hostOf(request.headers.get("referer"));
    if (!originHost || originHost !== request.headers.get("host")) {
      return new NextResponse(JSON.stringify({ error: "Cross-origin submissions are not allowed." }), {
        status: 403,
        headers: applySecurityHeaders(
          new Headers({ "content-type": "application/json", "cache-control": "no-store" }),
          nonce,
        ),
      });
    }
  }

  // Forward the policy on the request so the framework nonces its own inline
  // script tags (vinext reads the nonce from the CSP request header). Copy
  // the inbound headers first: the override list is the complete post-
  // middleware header set, so a fresh Headers() would drop cookies, host and
  // every other header the app relies on.
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("content-security-policy", buildCsp(nonce));

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  applySecurityHeaders(response.headers, nonce);
  return response;
}

export const config = {
  // Everything except immutable build assets (those never reach the Worker).
  matcher: ["/((?!_next/static|_next/image).*)"],
};
