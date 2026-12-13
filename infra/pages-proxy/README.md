# Pages reverse proxy for `moscooltech.work.gd`

`moscooltech.work.gd` is a free subdomain of `work.gd`. Cloudflare's free plan
does not allow a subdomain as a zone (API error 1116), so the Worker cannot own
the hostname directly. Cloudflare Pages does allow a custom subdomain with an
external CNAME, and its Functions can proxy to the Worker through a service
binding.

```
visitor -> Cloudflare Pages (moscooltech.work.gd, automatic TLS)
        -> service binding ORIGIN -> Worker `moscooltech`
```

## What is deployed

- Pages project: `moscooltech-proxy`
- Pages production URL: <https://moscooltech-proxy.pages.dev>
- Custom domain: `moscooltech.work.gd` (pending DNS)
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

## DNS record the domain owner must add

At FreeDomain.One (`moscooltech.work.gd` control panel -> **Domain DNS**),
remove the parking **A** record for the host and add:

| Type  | Name / Host | Value / Target                | TTL  |
| ----- | ----------- | ----------------------------- | ---- |
| CNAME | `@`         | `moscooltech-proxy.pages.dev` | 300  |

If the panel asks for the label relative to `work.gd`, use `moscooltech`
instead of `@`. A CNAME cannot coexist with the old A record, so remove the A
record first. Cloudflare issues the TLS certificate automatically once the
CNAME resolves; `work.gd`'s CAA records already allow Let's Encrypt.

## Verify

```sh
curl -sI https://moscooltech.work.gd | grep -i content-security-policy
```

The response should be the Worker's nonce-based CSP with a valid certificate,
and the address bar should stay on `moscooltech.work.gd` (not redirect to
workers.dev).

## After the custom domain is active

Set the Worker's `SITE_URL` to `https://moscooltech.work.gd` in
`wrangler.jsonc` and deploy. That updates canonical, Open Graph, sitemap,
robots and JSON-LD URLs. Keep the `moscooltech.dayotunde25.workers.dev` URL
working: the GitHub Actions daily-post job and rollback checks use it.

The Pages free plan allows 100,000 Function requests/day. Static assets are
proxied too, so a page load consumes several requests. Revisit if traffic
approaches that limit.
