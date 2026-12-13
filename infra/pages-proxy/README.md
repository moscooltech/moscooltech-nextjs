# Pages reverse proxy for `moscooltech.work.gd`

`moscooltech.work.gd` is a free subdomain of `work.gd`. Two DNS facts shape
this setup:

1. Cloudflare's free plan does not allow a subdomain as a zone (API error
   1116), so the Worker cannot own the hostname directly.
2. `moscooltech.work.gd` is delegated as its own DNS zone (it has SOA and NS
   records at `ns10`-`ns13.dnsexit.com`), so the bare name cannot be a CNAME.
   A CNAME cannot coexist with the mandatory SOA/NS records at a zone apex.

Cloudflare Pages does allow a custom **subdomain** with an external CNAME, and
its Functions can proxy to the Worker through a service binding. The site is
therefore served on `www.moscooltech.work.gd`, and the bare domain forwards to
it at the DNSExit level.

```
visitor -> https://www.moscooltech.work.gd
        -> Cloudflare Pages (automatic TLS)
        -> service binding ORIGIN -> Worker `moscooltech`

visitor -> https://moscooltech.work.gd
        -> DNSExit URL forwarding (301) -> https://www.moscooltech.work.gd
```

## What is deployed

- Pages project: `moscooltech-proxy`
- Pages production URL: <https://moscooltech-proxy.pages.dev>
- Custom domain: `www.moscooltech.work.gd` (pending DNS)
- Apex custom domain: `moscooltech.work.gd` (pending; kept only as a fallback
  in case an apex CNAME ever becomes possible)
- Worker service binding: `ORIGIN` -> `moscooltech`

The proxy itself is `public/_worker.js`. It forwards the original Request
unchanged, so the Worker sees the custom host, method, headers, cookies and
body. That keeps Next server actions and the same-origin form checks working.
The hop stays inside Cloudflare.

## Deploy from this directory

The project was created through the Pages API because the local Wrangler
version's `pages project create` path expects a Workers entrypoint. To ship a
new proxy version:

```sh
# from a directory with Wrangler available (the build mirror has it)
npx wrangler pages deploy public \
  --project-name moscooltech-proxy --branch main
```

`wrangler.toml` supplies the `ORIGIN` service binding and the compatibility
date.

## DNS records the domain owner must add

At FreeDomain.One (`moscooltech.work.gd` control panel):

### 1. CNAME for `www`

Open **Edit DNS** and add:

| Type  | Name / Host | Value / Target                | TTL  |
| ----- | ----------- | ----------------------------- | ---- |
| CNAME | `www`       | `moscooltech-proxy.pages.dev` | 300  |

DNSExit may show a default `www` CNAME to the bare domain; an explicit `www`
record replaces it. If the panel asks for a fully qualified name, use
`www.moscooltech.work.gd`.

### 2. Forward the bare domain

Open **URL Forwarding** (or **Add Services -> URL Forwarding**) and add:

| Host                   | Destination                     | Mode             |
| ---------------------- | ------------------------------- | ---------------- |
| `moscooltech.work.gd`  | `https://www.moscooltech.work.gd` | 301, no cloaking |

Do not use cloaking: it renders the destination in an iframe, which breaks
canonical URLs, deep links and search indexing. The forwarding service is free
for domains registered with DNSExit and includes HTTPS via a wildcard
certificate.

Cloudflare issues the Pages TLS certificate automatically once the `www`
CNAME resolves. `work.gd`'s CAA records already allow Let's Encrypt, which is
the CA Cloudflare selected for this hostname.

## Verify

```sh
curl -sI https://www.moscooltech.work.gd | grep -i content-security-policy
curl -sI https://moscooltech.work.gd | grep -i '^location:'
```

The first command should return the Worker's nonce-based CSP with a valid
certificate; the second should show a 301 to `https://www.moscooltech.work.gd`.
The address bar should never redirect to `*.workers.dev` or `*.pages.dev`.

## After the custom domain is active

Set the Worker's `SITE_URL` to `https://www.moscooltech.work.gd` in
`wrangler.jsonc` and deploy. That updates canonical, Open Graph, sitemap,
robots and JSON-LD URLs. Keep the `moscooltech.dayotunde25.workers.dev` URL
working: the GitHub Actions daily-post job and rollback checks use it.

The Pages free plan allows 100,000 Function requests/day. Static assets are
proxied too, so a page load consumes several requests. Revisit if traffic
approaches that limit.
