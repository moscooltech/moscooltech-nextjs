/**
 * Cloudflare Pages reverse proxy for the `moscooltech` Worker.
 *
 * Why this exists: `moscooltech.work.gd` is a free subdomain of `work.gd`,
 * which is not a registrable domain on Cloudflare's free plan. Cloudflare
 * rejects it as a zone (API error 1116), so the Worker cannot use a Workers
 * Custom Domain directly. Cloudflare Pages supports custom subdomains through
 * a CNAME without the domain being a zone, and a Pages Function can hand the
 * request to the Worker over a service binding.
 *
 * The original Request is forwarded unchanged: the Worker sees the custom
 * host, method, headers, cookies and body. That keeps Next server actions and
 * the same-origin form checks working. Service bindings stay inside
 * Cloudflare, so there is no public proxy hop.
 */
export default {
  async fetch(request, env) {
    return env.ORIGIN.fetch(request);
  },
};
