import assert from "node:assert/strict";
import test from "node:test";
import { buildCsp, generateNonce, nonceFromCsp } from "../lib/csp.ts";

function directive(csp, name) {
  return csp.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) ?? "";
}

test("script-src blocks injected inline scripts (negative)", () => {
  const scriptSrc = directive(buildCsp("test-nonce"), "script-src");
  assert.ok(scriptSrc, "script-src directive is present");
  assert.ok(
    !scriptSrc.includes("'unsafe-inline'"),
    "script-src must not allow 'unsafe-inline' (inline <script> and event handlers)",
  );
  assert.ok(!scriptSrc.includes("'unsafe-eval'"), "script-src must not allow 'unsafe-eval'");
});

test("script-src keeps the intended nonce chain working (positive)", () => {
  const scriptSrc = directive(buildCsp("test-nonce"), "script-src");
  assert.ok(scriptSrc.includes("'nonce-test-nonce'"), "the request nonce is trusted");
  assert.ok(scriptSrc.includes("'strict-dynamic'"), "scripts loaded by a nonced script are trusted");
  // CSP2 browsers ignore strict-dynamic and fall back to the host list.
  assert.ok(scriptSrc.includes("'self'"), "self-hosted bundles remain allowed");
  assert.ok(
    scriptSrc.includes("https://static.cloudflareinsights.com"),
    "Cloudflare Web Analytics remains allowed for CSP2 browsers",
  );
});

test("generateNonce returns 16 random bytes of CSP-safe base64", () => {
  const first = generateNonce();
  const second = generateNonce();
  assert.notEqual(first, second, "nonces must not repeat across requests");
  assert.match(first, /^[A-Za-z0-9+/]{22}==$/, "16 bytes encode to 22 base64 chars + padding");
  assert.equal(Buffer.from(first, "base64").length, 16);
  assert.ok(!/[&><\u2028\u2029]/.test(first), "vinext rejects HTML-escape characters in nonces");
});

test("nonceFromCsp round-trips the policy and fails closed", () => {
  const nonce = generateNonce();
  assert.equal(nonceFromCsp(buildCsp(nonce)), nonce);
  assert.equal(nonceFromCsp(undefined), null);
  assert.equal(nonceFromCsp("script-src 'self'"), null);
});
