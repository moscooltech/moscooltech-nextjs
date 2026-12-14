# Handoff — Moscool Technical Services on Cloudflare Workers

Updated 2026-11-11. This file is for whoever picks this up next, especially an agent
with Cloudflare MCP server access. It records **why the rewrite exists**, **what is
finished and verified**, **what is still missing**, and **what is blocked on
credentials/tooling this environment did not have**.

---

## 0. Update — 2026-11-11: deployed and verified live

The site is live at **https://moscooltech.dayotunde25.workers.dev** (Worker `moscooltech`,
account `e35a9dfc89c860cfe3ec826b6fcff1bb`). Every §8 checklist item was exercised
against the real bindings and passed:

| Check | Result |
| --- | --- |
| Public pages `/`, `/guides`, `/guides/:slug`, `/marketplace`, `/work/:slug` | 200, real D1 content, FAQPage JSON-LD on guides |
| `robots.txt`, `sitemap.xml`, `llms.txt` | 200, generated from D1 |
| Contact form → `contact_submissions` → `/admin/leads` | End-to-end lead visible in admin |
| Admin login (server action) | 303 + signed `mt_admin` cookie; all five admin pages 200 |
| Cron (authorized) | `cleanup_news` ran, `job_runs` row written |
| Cron (unauthorized) | 401, fails closed |
| **AI generation** | Topic → `@cf/meta/llama-3.3-70b-instruct-fp8-fast` (Workers AI binding, guided JSON) → unpublished draft with 3 FAQs, 24.5 s, audit row `provider: workers-ai` |

Changes made this session (all in git):

1. **Real binding IDs in `wrangler.jsonc`** — D1 `moscooltech-db`
   (`e01f96c8-b920-48b3-a721-7fac663e979d`) and KV `VINEXT_KV_CACHE`
   (`d6148e891ef04046868229bcb63600e2`), both created via the Cloudflare MCP server.
   Schema (`migrations/0000_init.sql`) and seed (9 posts, 24 FAQs) applied and verified
   by row count over the D1 HTTP API.
2. **`"vars"` block added** — verified NAP from the Flask app (`app.py` defaults:
   Agbado Station address, Ifo / Ogun State, phone, email), the Google Maps review
   fallback URL, `SITE_URL` (workers.dev), and Workers AI model config.
3. **Workers AI replaced the external-provider default** for the content studio
   (owner's call). `lib/ai.ts` now prefers the free `AI` binding
   (`@cf/meta/llama-3.3-70b-instruct-fp8-fast`, `response_format: json_schema` —
   guided JSON supported by that model); the OpenAI-compatible fetch path is kept as
   fallback when `AI_API_KEY` is set and no binding exists. `wrangler.jsonc` gains the
   free `"ai": { "binding": "AI" }`; `db/index.ts` gained the binding key and a loose
   structural type.
4. **Build-time prerender removed** (`vite.config.ts` no longer sets
   `prerender: { routes: "*" }`). Why: at build time `cloudflare:workers` bindings do
   not exist, so `/`, `/guides` and `/marketplace` prerendered as **empty** snapshots
   and the deployed Worker served them indefinitely — real content never appeared.
   With the option removed, those ISR routes render on first runtime request with real
   bindings (verified) and refresh per their `revalidate = 300`. Consequence: a page
   view now runs the Worker + 2–3 single-query D1 reads; static assets still bypass
   the Worker. Well inside Free limits (100k req/day, 5M D1 rows read/day) for SMB
   traffic. Do not restore `prerender: "*"` without first solving the empty-snapshot
   problem.
5. **`db/index.ts` `resetDb()` fixed** (§6): declarations moved above it; it now also
   clears the memoised binding snapshot.
6. **`app/api/hello/route.ts` deleted** (scaffold leftover, §6).
7. **Secrets set on the Worker** (via `wrangler secret put`, values not committed):
   `ADMIN_PASSWORD` (owner-chosen), `SESSION_SECRET`, `CRON_SECRET` (generated,
   stored outside the repo). `TURNSTILE_SECRET` deliberately unset — see below.
8. **Deployed twice with `wrangler deploy`** using an account-owned API token the
   owner pasted (stored only in `/tmp/opencode/cf_token`, chmod 600, never
   committed). Bundle: 1455 KiB / **404.24 KiB gzip (13% of the 3 MiB cap)**.

Still open after this session:

- **Turnstile is deferred, not skipped.** Turnstile does not support `workers.dev`
  domains, and the custom domain is still being connected (see §0.6). Until it is
  active: forms rely on the honeypot + per-IP rate limit, `TURNSTILE_SECRET` stays
  unset (siteverify is skipped by design), and no widget renders. Once the domain
  is live: create the widget (the API **can** do it —
  `POST /accounts/{account_id}/challenges/widgets`), set `TURNSTILE_SECRET` as a
  Worker secret, and rebuild with `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the build env
  (§5.2 trap). The MCP connection already covers this.
- The KV **data** cache never writes on Workers (zero keys in `VINEXT_KV_CACHE`).
  Harmless today — pages render correctly from D1 each time and the KV adapter's
  CDN-side behaviour is not relied on — but if per-view D1 reads ever matter, this is
  the thread to pull (vinext's KV adapter `set()` path on Workers).
- `/marketplace` is empty by design: the seed contains no `post_type='sale'` rows and
  the page filters `post_type='sale'` — same as the Flask production app.
- `cf auth login` (Cloudflare CLI, installed at the owner's request during agent
  setup) has not completed OAuth — every deploy so far used `wrangler` with the
  account-owned token. The project has a `wrangler.jsonc`, so per its own user-level
  instruction the CLI is not needed here.
- GitHub Actions secrets are set (owner, 2026-11-11): `CLOUDFLARE_API_TOKEN`,
  `CLOUDFLARE_ACCOUNT_ID`. Run #2 passed all steps (ci install → migrations → build →
  deploy) in 40 s and the live site re-verified afterwards. The two `NEXT_PUBLIC_*`
  vars are deliberately unset — empty falls back gracefully (no Turnstile widget, no
  GA snippet) — so add them only when a domain (Turnstile) and a GA4 ID exist.
- No external scheduler is wired yet — §4.6's HTTP cron note still applies
  (`POST /api/cron?job=…` + `x-cron-secret`).

Test data left in place on purpose: one lead named `DEPLOY TEST — delete me` (safe to
delete from `/admin/leads`), one consumed `content_topics` row (id 1, status
`generated`), and draft post 10 (unpublished) from the AI smoke test.

### 0.1 UI redesign — 2026-11-11 (web-animation-design skill)

Owner asked for a better "feel"; rebuilt the visual layer per the
`web-animation-design` skill (Emil Kowalski easing/timing rules), direction chosen
by owner: **polished premium** (warm palette kept, motion added).

- **Fonts were referenced but never loaded** — the site rendered in system fonts.
  Now self-hosts variable `Inter` (48 KB) and `Space Grotesk` (22 KB) latin subsets
  in `public/fonts/`, preloaded in the root layout.
- Motion layer in `globals.css`: easing tokens (ease-out entrances, ease hovers,
  linear only for marquee/ambient), scroll-reveal system, hero entrance stagger,
  marquee trust bar, button shine/press, card lift + accent rule, WhatsApp FAB
  with pulse, mobile menu (200 ms paired panel/scrim, origin at trigger),
  header scroll-condense (paint-only properties).
- New client components: `scroll-reveal.tsx` (IntersectionObserver, re-runs per
  pathname), `floating-actions.tsx` (hidden on `/admin`), `header-client.tsx`
  (mobile menu + scroll state); `site-header.tsx` stays a server wrapper passing
  NAP as props.
- **`lib/nav.ts` added** — static constants (NAV/SERVICES/SERVICE_AREAS) moved out
  of `lib/site.ts` because a client component importing `site.ts` pulls the
  server-only `bindings()` into the client graph and breaks the build
  (`cloudflare:workers` unresolved). `site.ts` re-exports them for server code.
- Progressive enhancement: reveal-hidden states only apply under `html.js`
  (inline script); no-JS users and crawlers always see full content.
  `prefers-reduced-motion` gets explicit per-component overrides (content never
  hidden), hover transforms gated behind `@media (hover:hover)`.
- Bundle: 393 KiB gzip (was 404) — all animation is CSS + ~1 KB of JS.

### 0.2 Privacy, consent and security hardening — 2026-11-11

- **`/privacy`** — full policy written for this site's actual data flows (contact +
  feedback forms → D1, `mt_admin` strictly-necessary cookie, localStorage consent
  choice, Cloudflare hosting/Turnstile, NDPA 2023 + GDPR rights, retention periods).
  In the sitemap, footer and contact-form note.
- **Cookie consent banner** (`components/cookie-consent.tsx`): appears 800 ms after
  load (250 ms ease-out entrance), stores the choice in localStorage key
  `mt-cookie-consent` (`accepted`/`declined`), hidden on `/admin`. The site sets no
  tracking cookies today; **if optional analytics are ever added, they must check
  that key and stay off unless it is `accepted`**.
- **`middleware.ts`** (vinext supports the Next middleware convention):
  - Security headers on every Worker-served response: per-request nonce CSP
    (`script-src 'nonce-…' 'strict-dynamic' 'self'
    https://static.cloudflareinsights.com`; `style-src 'self' 'unsafe-inline'`
    because React inline style attributes cannot carry a nonce; `connect-src`/
    `frame-src` include `challenges.cloudflare.com` for Turnstile), HSTS,
    `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`
    (camera/mic/geo/payment/usb/interest-cohort off), `X-Frame-Options: DENY` +
    `frame-ancestors 'none'`. The nonce is generated in middleware, forwarded on
    the request headers, and read by the async layout/pages to nonce every script
    (framework scripts, the analytics beacon and JSON-LD). Regression tests:
    `tests/csp.test.mjs` (4 tests, run in CI before deploy).
  - CSRF: POSTs to `/api/contact` and `/api/feedback` must carry an `Origin` or
    `Referer` whose host equals the request host, else 403. `/api/cron` is exempt
    (authenticates by `x-cron-secret`; external schedulers send no Origin).
- **`public/_headers`** — asset-baseline for files that bypass the Worker:
  `Referrer-Policy`, and immutable font caching (`max-age=31536000, immutable`).
  Don't add `nosniff` here — the asset layer already sends it (duplicates show as
  `nosniff, nosniff`).
- Already-present defenses verified intact: per-IP rate limits on both forms,
  honeypot field, HttpOnly/Secure/SameSite=Lax admin cookie, cron fails closed.
- Middleware deprecation note: vinext/Next 16 prefer the `proxy.ts` name; the
  warning is benign and `middleware.ts` works on the current vinext version.

### 0.4 Daily auto-poster + AI images + NewsData fix — 2026-11-16

Daily SEO post pipeline (commit `dd4ab3b`, deployed + smoke-tested):

- **lib/daily-topics.ts** — 30-topic SEO pool built on the content-strategy
  methodology: all searchable, buyer-stage questions ("how to", "vs", "why"),
  keyword per topic, rotating across AC / refrigeration / solar / electrical,
  Nigerian phrasing, zero overlap with existing evergreen guides. Refill the
  array when a run reports "topic pool is exhausted" (~1 post/day = ~1 month
  per 30 topics; mark new ones so they don't repeat).
- **lib/generate.ts** — `generateTopicById(id, { publish })`: the admin AI
  studio still produces reviewable DRAFTS (publish defaults false); the daily
  path auto-publishes. After generation it tries an image (soft-fail), and a
  new `metaFromContent()` fallback fixes the old raw-slice meta description
  ("## Introduction…" no longer leaks into the meta tag). New
  `generateDailyPost()` picks the first pool topic that has no
  `content_topics` row (any status = used), queues it, generates, publishes.
- **lib/jobs.ts** — `daily_post` added to JOB_NAMES; `runJob(job, force)`
  bypasses the once-per-day window on force; daily_post only records its
  job_runs row on SUCCESS, so a failed day leaves no row and the scheduler's
  retry actually re-runs it. fetch_news message now carries the detail.
- **app/api/cron** — job list served from JOB_NAMES; `?force=1` supported on
  POST (idempotent daily window otherwise unchanged); GET /api/cron = history.
- **.github/workflows/daily-post.yml** — schedule `5 5 * * *` (06:05 WAT),
  3 attempts 60 s apart, concurrency-guarded; needs repo secret CRON_SECRET
  (set 2026-11-16 via gh CLI). Manual trigger: Actions → Daily post → Run.

Images (Workers AI → Cloudinary, URL-only in D1):
- **lib/images.ts** — `flux-1-schnell` via the AI binding (free tier,
  ~25 Neurons/image vs 10 000/day allocation), prompt built from topic +
  keyword with a no-text/no-logo guard, response-shape normaliser, and
  `attachImageToPost()` which uploads then writes `posts.image_url` +
  `imageAlt`. Any failure returns `{ ok: false, reason }` — the post still
  publishes imageless.
- **lib/cloudinary.ts** — signed upload (SHA-1 of sorted params + secret per
  Cloudinary docs) with unsigned-preset fallback; `cloudinaryConfigured()`
  gates the feature. Only the returned `secure_url` is stored in D1; CSP
  img-src already allows https (no change needed).
- Guide pages already wire `imageUrl` into og:image + Article JSON-LD — no
  extra wiring was needed. **Pending: Cloudinary credentials.** Ask the user
  for CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET (or
  an unsigned preset name), then `wrangler secret put` each — dashboard
  variables get wiped by every deploy. Until set, posts publish imageless
  ("Cloudinary not configured" in the job log).

NewsData fix (diagnosis + code):
- **Cause:** NEWSDATA_API_KEY was added as a dashboard plain-text VARIABLE,
  which every wrangler deploy wipes (mine and CI's). Secret list showed only
  ADMIN_PASSWORD / CRON_SECRET / SESSION_SECRET — the key was gone, and the
  job's vague message masked the 401.
- **Fix in place:** lib/news.ts now returns `{ imported, detail }` — the job
  log states exactly why a run imported zero (missing key / HTTP status /
  network error / no keyword matches). Admin fetchNewsAction updated.
- **Pending:** user must paste the key once → `wrangler secret put
  NEWSDATA_API_KEY` → then test `POST /api/cron?job=fetch_news&force=1`.
  Secrets survive deploys.

Smoke test (2026-11-16): seeded test topic 3 → `generate_ai?force=1` → post
14 (draft, published=0, 3 FAQs, Workers AI success 27.6 s, image_url NULL =
soft-fail as designed) → all test rows deleted afterwards. Committed
`dd4ab3b`, pushed; CI deploys on push.

**Next session starter:** done — see below.

**Secrets set (2026-11-16, durable `wrangler secret put`, survive deploys):**
NEWSDATA_API_KEY, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY,
CLOUDINARY_API_SECRET (copies in /tmp/opencode/cf_secrets, never committed).
Worker now carries 7 secrets: ADMIN_PASSWORD, CRON_SECRET, SESSION_SECRET +
those four. Reminder for the user: never re-add these as dashboard
plain-text variables — every deploy wipes variables, not secrets.

**NewsData — fixed and verified.** Two real bugs behind "0 imported":
1. Query length: 9 keyword-quoted terms (~190 chars) exceed NewsData's
   100-char `q` limit → 422 UnsupportedQueryLength. Fixed with a 5-term
   QUERY_TERMS query (~79 chars); the full NEWS_KEYWORDS list still does
   precision filtering locally.
2. `fetchNews()` fed raw Drizzle builders to the platform `DB.batch()` via a
   wrong `as unknown as D1PreparedStatement[]` cast → D1_ERROR Malformed
   input. Fixed: `db().batch(statements)` (Drizzle's own batch).
Result: `fetch_news: imported 1 article(s) — matched 1 of 10 result(s)`.

**Images — fixed and verified.** First attempt proved the topic-title prompt
makes flux-1-schnell bake garbled headline text into the image ("HOW TO
CHOOSE THE TTU…") and that "no text" negative phrasing doesn't help.
Rewrote `imagePrompt()` as purely visual scene templates keyed off topic
content (AC / refrigeration / solar / electrical workbench), never title
phrasing. Second attempt: clean editorial photo (split AC, living room,
condenser) — 200 on Cloudinary, 290 KB jpg.
`daily_post?force=1` → post 17 "How to Choose the Right AC Size for a Room
in Nigeria (BTU Guide)" published WITH image; verified live: og:image and
Article JSON-LD image both point at the Cloudinary URL; /guides lists it.
(Post 15/16 test rows were deleted; D1 holds only the URL.)

### 0.5 Self-refilling topic pool — 2026-11-16

The daily pool is a D1 table now (migration `0001_topic_pool.sql`, seeded with
the 30 curated topics; `lib/daily-topics.ts` deleted). System refills itself:

- **lib/topic-pool.ts** — `pickNextTopic()` (oldest queued first, stable
  curated order), `markTopicUsed()`, `poolStats()`/`listQueuedTopics()` for
  the admin UI, and `refillTopicPool(count=30)`: when the queue is dry the
  Worker asks Workers AI (llama-3.3-70b, guided JSON) to plan the next batch
  under the content-strategy rules — searchable buyer-stage topics, practical
  information gain, four service lines balanced, Nigerian phrasing, and a
  ban-list of everything already planned/queued/published (pool +
  content_topics + posts titles, normalised). zod-validated; one `db.batch()`
  insert. Returns 0 on all-repeats → treated as failure.
- **lib/generate.ts `generateDailyPost()`** — consumes a pool row, marks it
  used, and tops the queue back up to 30 whenever ≤ 5 remain (low-water
  refill fails soft so a bad planning day can't fail a post day). Result
  message reports `pool refilled +N`.
- **Admin AI studio** — new "Daily topic pool" card: queued/used/curated/
  AI-planned counts + the next 15 queued topics with a Prune button
  (`deletePoolTopicAction`, only removes status='queued' rows). Curation
  without blocking automation.
- **Planner prompt tuning** — first AI batch had service-page listicles
  ("Best Electrical Contractors…") and filler ("Why ACs are Important…");
  prompt now explicitly forbids contractor listicles, importance essays and
  advert-style topics. Watch batch #2's quality in ~a month.

End-to-end test passed: pool emptied → `daily_post?force=1` → planner
produced +30 → published post 18 "Cost of Air Conditioning Installation in
Lagos" with image, message `pool refilled +30`. Test AI rows then deleted and
the curated queue restored (29 queued; pool ids 1 + the post-18 topic stay
'used' for dedupe). Committed after deploy; CI deploys migrations on push.



### 0.3 SEO audit fixes + brand logo — 2026-11-12

External SEO audit (17 screenshots in `~/work/seo check/`, dated 2026-11-11) graded
the site **C+** (On-Page B · GEO A+ · Links F · Usability B- · Performance B+),
21 recommendations. All code-fixable items were fixed and verified live:

- **Title tag 75→57 chars**: default is now
  `Moscool Technical Services | AC, Solar & Electrical Lagos` (50–60 range).
- **Meta description 162→147 chars** (120–160 range), keeps the 24/7 hook.
- **Homepage canonical** — layout metadata now sets `alternates.canonical: "/"`;
  per-page canonicals (guides/marketplace/privacy/work) override it.
- **HTTPS redirect** — middleware 308s any `x-forwarded-proto: http` request
  (verified: pages + font assets). This was a real finding: workers.dev served
  200 over plain HTTP before.
- **Favicon** — generated from the brand's icon-only "M" mark
  (`favicon-32.png`, `favicon-192.png`, `apple-touch-icon.png` 180 flattened on
  white, all referenced via metadata `icons`).
- **og:image** — new `/og.png` (1200×630, full horizontal logo on white);
  wired through `openGraph.images` + `twitter.card summary_large_image`.
- **JSON-LD** upgraded to `@graph`: HVACBusiness now carries `logo`
  (`/logo/moscool-mark-512.png`) and real `image`; added a `WebSite` entity.
- **Thin content (688 words)** — homepage FAQ section with 6 real Q&As
  (pricing, emergency, areas, warranty, commercial, solar) + matching FAQPage
  JSON-LD (note: Google retired FAQ rich results May 2026; markup serves AI
  answer engines). Visible word count now ~975.
- **Analytics** — Cloudflare Web Analytics (free, cookieless) created via API;
  beacon token `14a0727f1229428d9a2f11532570ae2a` in layout; CSP updated
  (`script-src` + `static.cloudflareinsights.com`, `connect-src` +
  `cloudflareinsights.com`). View data in the CF dashboard → Web Analytics.
  Privacy policy + consent banner wording updated to reflect it (cookieless =
  no consent gate needed); policy "last updated" bumped to 2026-11-12.
- **Logo assets** (`public/`, from `~/work/logo/`): `logo/moscool-mark-96.png`
  (header mark, replaces the placeholder "M" box), `logo/moscool-mark-512.png`
  (JSON-LD logo). The icon source PNG had a clipped text sliver at x≥755 which
  was cropped before trimming to a transparent square. Old circular
  "Air Conditioner Services" badge JPG deliberately not used (outdated brand).

Audit items deliberately **not** code fixes:
- Backlinks (F): ongoing marketing task (GBP, directories, partnerships).
- Social profile links (FB/X/IG/LinkedIn/YouTube): profiles don't exist yet —
  create them, then add `sameAs` to JSON-LD + footer.
- SPF/DMARC: email is @gmail.com; those records belong to the sending domain.
- Plain-text email in footer: kept intentionally (contact transparency is an
  E-E-A-T trust signal; rate limits + honeypot already protect the forms).
- Inline styles / render-blocking CSS: framework-level, no perf harm (stagger
  delays are style attributes by design).




Repository: <https://github.com/moscooltech/moscooltech-nextjs> (branch `master`)
Original app: `../moscooltech` — Flask, ~1,800-line `app.py`, Neon Postgres.

---

### 0.6 — 2026-12-13: nonce CSP + custom-domain proxy

**CSP.** Production had been serving `script-src 'self' 'unsafe-inline' …`, which
defeats most of CSP's XSS protection. Replaced with a fresh per-request nonce
(`lib/csp.ts`, `middleware.ts`): the middleware generates the nonce, copies the
request headers before adding it (vinext's middleware override list drops
unlisted headers — including cookies — if the original header object is
mutated), and forwards it on `x-mt-csp-nonce`. The async layout and pages read
it via `headers()` and nonce every script tag: framework entry scripts, the
`js` class gate, the Cloudflare Web Analytics beacon and all JSON-LD blocks.
`style-src` keeps `'unsafe-inline'` because React renders `style={{…}}` as
inline style attributes; inline styles cannot execute JavaScript. No
`unsafe-inline` remains in `script-src`. Verified on production: 12/12
homepage scripts and 16/16 guide scripts carried the matching nonce. Tests:
`node --test tests/csp.test.mjs` (4/4), wired into
`.github/workflows/deploy.yml` before the deploy.

**Custom domain.** The owner's domain is the free subdomain
`moscooltech.work.gd` (FreeDomain.One / DNSExit). Cloudflare cannot add it as a
zone on the Free plan: the parent `work.gd` is not in the Public Suffix List,
so Cloudflare treats the name as a non-registrable subdomain (API error 1116;
partial setup 1104 and secondary setup 1111 were also rejected). The name is
also delegated as its own DNS zone (SOA + NS at ns10–ns13.dnsexit.com), so its
apex cannot be a CNAME.

Solution: a Pages reverse proxy. `infra/pages-proxy/public/_worker.js` forwards
the original Request over a service binding (`ORIGIN` -> Worker `moscooltech`);
the hop stays inside Cloudflare and preserves method, headers, cookies and
body, so server actions and the middleware same-origin checks keep working.
Pages project `moscooltech-proxy`, production URL
`https://moscooltech-proxy.pages.dev`, verified serving the Worker's nonce CSP.

Live host is **`https://www.moscooltech.work.gd`** (CNAME ->
`moscooltech-proxy.pages.dev`), with a valid Let's Encrypt certificate issued
by Pages. `SITE_URL` is set to that host and deployed, so canonical, Open
Graph, sitemap, robots and JSON-LD URLs use www. The bare domain is handled by
DNSExit URL forwarding; its destination must be
`https://www.moscooltech.work.gd` (the forwarding service preserves paths and
query strings). Serving the bare name directly would need a registrable domain
on Cloudflare or a DNS provider with apex CNAME/ALIAS support. The apex custom
domain was removed from the Pages project because it can never validate behind
the forwarding service.

---

## 1. The intention

The original site is a Flask app for an HVAC / refrigeration / solar / electrical
business in Ogun & Lagos, Nigeria. It grew into a public site plus a small CRM, an AI
content studio and a news aggregator. It worked, but it needed a card-gated host and a
Postgres instance. The owner wants all of it to run **at $0/month with no payment card
on file, and stay that way**.

That constraint drives every other decision:

| Requirement | Consequence |
| --- | --- |
| No card, ever | Workers **Free** + D1 **Free** + KV free tier only. No R2, no Workers Image Resizing, no Hyperdrive, no paid Durable Objects, no Vercel/Netlify paid tiers. |
| Survive 100k req/day | Public pages are prerendered or ISR-cached; a page view runs no application code. |
| 10 ms CPU per invocation | No bcrypt/argon2 at login, no per-request HTML templating, no image processing. |
| 3 MiB compressed bundle | No headless browser, no large SDKs, no `next/image` runtime. |
| D1 Free: 500 MB, ~50 queries/invocation | Single-query list reads; `batch()` where several writes are needed. |
| SEO must not regress | Server-rendered HTML for every public URL, plus `robots.txt`, `sitemap.xml`, `llms.txt`, JSON-LD, canonicals and 308 redirects for old URLs. |

**Functional target: full v1 parity** — public marketing site (services, portfolio,
guides with FAQ schema, marketplace, news), CRM (contact + feedback submissions, lead
statuses, notes), AI content studio (topics → generation → unpublished drafts), and the
news pipeline (fetch → review → publish → cleanup), with the Flask app's spam protection
(honeypot, Turnstile, per-IP rate limit) on every public form.

The development environment matters and is easy to forget: this was built in an
**Ubuntu proot inside Termux on an Android phone**. See §7.

---

## 2. Stack and why

| Choice | Reason |
| --- | --- |
| **vinext** (Next.js App Router on Vite 8 / Rolldown) | Next.js on Workers without the paid adapter. |
| **React Server Components** | Public pages static/ISR; admin dynamic but server-rendered (no client JS for tables and forms). |
| **TypeScript** | The data layer is the risky part; types catch schema drift. |
| **Tailwind v4** | No runtime CSS-in-JS (CPU budget), small output. |
| **Drizzle over D1** | Typed SQL with no Prisma engine binary (impossible on Workers Free). |
| **Zod** | Validates every form payload, and the model's JSON, before it reaches D1. |
| **Wrangler** for deploy/migrations/secrets | `cf` was deliberately skipped; Wrangler is the stable documented path. |

Rendering model — the part most likely to be broken by a careless edit:

- Public content routes → `revalidate = 300` (ISR) **plus** `revalidatePath()` after an
  admin save, so edits appear immediately without regenerating per visitor.
- `/_next/static/*` → asset store, which does **not** count toward 100k requests/day.
- Admin and API routes → dynamic, uncached. The admin layout is `force-dynamic` because
  every page there reads the session cookie.

---

## 3. Measured evidence

`wrangler deploy --dry-run` against the current tree — keep this as the regression
baseline; past ~2.4 MiB gzip it will stop deploying on Free.

```
Total Upload: 1455.88 KiB / gzip: 404.10 KiB     (limit 3 MiB gzip — 13% used)
SSR bundle: ssr/index.js  300.18 kB / gzip 95.05 kB
Server index.js           273.41 kB / gzip 73.29 kB
Build time: ~20 s (5 phases)
```

Production build (`sh scripts/cf-run.sh build`), all five phases green:

```
Pre-rendered 4 routes (19 skipped)
ISR (300s): /, /guides, /guides/:slug, /marketplace, /work/:slug
Dynamic:    /admin, /admin/leads, /admin/leads/:id, /admin/posts,
            /admin/posts/:id, /admin/posts/new, /admin/news, /admin/ai
API:        /api/contact, /api/cron, /api/feedback, /robots.txt,
            /sitemap.xml, /llms.txt
```

Note `/admin/login` is reported as `?` (unclassified) by vinext's static analysis — it
calls `isAuthenticated()`, so it is dynamic in practice.

---

## 4. What is done

### 4.1 Infrastructure and config
- `wrangler.jsonc` — Worker `moscooltech`, compat date `2026-11-09`, `nodejs_compat`,
  assets from `dist/client` with `run_worker_first` so `/_next/static/*` bypasses the
  Worker, observability on. D1 `database_id` and KV `id` are now real (§0).
  There is deliberately **no `triggers` block** — see §4.6.
- `vite.config.ts` — vinext with `kvDataAdapter()` (ISR cache in KV),
  `staticAssetsAdapter()` (CDN cache headers) and `prerender.routes: "*"`.
- `next.config.ts`, `tsconfig.json`, `postcss.config.mjs`, `drizzle.config.ts`,
  `package-lock.json` (so CI can use `npm ci`).
- `scripts/setup-env.sh` (Node 22 into `/opt/node22`), `scripts/cf-run.sh` (build mirror,
  §7), `scripts/build-seed-sql.mjs`.
- `.github/workflows/deploy.yml` — migrations → build → deploy on push to `master`, with
  `NEXT_PUBLIC_*` supplied at build time from repository variables.

### 4.2 Data layer
- `db/schema.ts` — eleven tables: `posts`, `post_faqs`, `contact_submissions`,
  `lead_statuses`, `lead_notes`, `feedback_submissions`, `news_articles`,
  `content_topics`, `ai_generations`, `job_runs`, `rate_limits`. `rate_limits` is
  declared **before** the exported `schema` object; moving it breaks the Drizzle types.
- `db/index.ts` — `bindings()` reads the Worker `env` key-by-key inside `try/catch`.
  Load-bearing: at build-time prerender `cloudflare:workers` bindings do not exist and
  any property read throws, which used to fail the build. Do not "simplify" to `env.DB`.
- `db/queries.ts` — public reads, each wrapped in `safe()` so an unmigrated database
  renders an honest empty page instead of a 500.
- `migrations/0000_init.sql` — full DDL.
- `db/seed-data.json` + `db/seed.sql` — generated from `moscooltech/seed_data.py`:
  9 posts, 24 FAQs. Regenerate with the script rather than editing `seed.sql`.

### 4.3 Public site (Flask route parity)
| Route | File | Notes |
| --- | --- | --- |
| `/` | `app/page.tsx` | Home, services, contact form |
| `/guides` | `app/guides/page.tsx` | ISR index |
| `/guides/[slug]` | `app/guides/[slug]/page.tsx` | Article + FAQPage JSON-LD |
| `/work/[slug]` | `app/work/[slug]/page.tsx` | Portfolio case study |
| `/marketplace` | `app/marketplace/page.tsx` | ISR |
| `/post/[id]` | `app/post/[id]/page.tsx` | 308 redirect to `/guides/[slug]` |
| `robots.txt`, `sitemap.xml`, `llms.txt` | `app/*/route.ts` | Generated from D1 |

Also `app/layout.tsx` (HVACBusiness JSON-LD, GA4 when `GA_MEASUREMENT_ID` is set),
`app/not-found.tsx`, and components `site-header`, `site-footer`, `post-card`,
`article-body`, `contact-form`, `turnstile-widget`.

`<img>` is used everywhere, never `next/image` — Workers Image Optimization is paid.

### 4.4 Public API and spam protection
- `app/api/contact/route.ts` — Zod validation → honeypot field `company_website`
  (bots get a fake success) → per-IP fixed window (5 / 15 min) → Turnstile → insert into
  `contact_submissions`; a write failure returns "call us instead" rather than losing a
  lead silently.
- `app/api/feedback/route.ts` — same pattern into `feedback_submissions`.
- `lib/rate-limit.ts` — one `INSERT … ON CONFLICT … RETURNING` per check (D1 budget),
  **fails open** so a counter error never blocks a real enquiry.
- `lib/turnstile.ts` — server-side siteverify with the client IP; skips verification when
  `TURNSTILE_SECRET` is unset so local development works.

### 4.5 Admin (all pages are real server components)
- `lib/auth.ts` — single shared `ADMIN_PASSWORD`, compared in constant-ish time; session
  cookie is `<expiry>.<hmac-sha256>` over `admin:v1:<expiry>` via WebCrypto, 12 h TTL,
  HttpOnly + SameSite=Lax + Secure in production. **Deliberately not bcrypt** — 10 ms
  CPU budget. Requires `SESSION_SECRET`.
- `app/admin/actions.ts` — `loginAction`, `logoutAction`, `updateLeadAction`,
  `addLeadNoteAction`, `savePostAction`, `deletePostAction`, `createNewsAction`,
  `deleteNewsAction`, `fetchNewsAction`, `cleanupNewsAction`, `createTopicAction`,
  `generateTopicAction`, `requeueTopicAction`, `deleteTopicAction`.
- Pages, all `force-dynamic` and rendered from `db()` with server actions for writes:
  - `/admin` — overview: counts, pipeline by stage, open value, latest leads/posts/news.
  - `/admin/leads` — filterable board (status chips from `searchParams`), open value.
  - `/admin/leads/[id]` — enquiry detail, status + estimated value form, notes timeline.
  - `/admin/posts` — every post with type, state badge, edit and delete.
  - `/admin/posts/[id]`, `/admin/posts/new` — `components/admin/post-form.tsx`.
  - `/admin/news` — fetch / cleanup / add-by-hand / delete, with result banners.
  - `/admin/ai` — topic queue with per-topic generate + requeue + delete, recent runs.

Previous revision of this repo shipped those seven pages as `GET()` route handlers inside
`page.tsx` files, which never rendered. That is fixed; the build now classifies them as
dynamic pages (§3).

### 4.6 Jobs and AI
- `lib/news.ts` — `fetchNews()` (keyword-filtered NewsData.io pull, one `D1 batch()`) and
  `cleanupNews()` (30-day prune of API-fetched items only). Shared by admin and cron.
- `lib/ai.ts` — `generateDraft()` against any OpenAI-compatible `/chat/completions`,
  `response_format: json_object`, 25 s `AbortSignal.timeout`, output validated with Zod.
  Config: `AI_API_KEY`, `AI_PROVIDER`, `AI_MODEL`, `AI_BASE_URL`.
- `lib/generate.ts` — turns one `content_topics` row into an **unpublished** draft post
  (+ FAQs, + `ai_generations` row), recording failures on the topic for requeue.
- `lib/jobs.ts` — `runJob(name)`, `alreadyRanToday()` and `jobStats()` over real
  `job_runs` columns (`id`, `job`, `ran_at`, `result`).
- `app/api/cron/route.ts` — `POST ?job=fetch_news|cleanup_news|generate_ai` authorised by
  a **constant-time** check against `bindings().CRON_SECRET`; fails closed when the secret
  is unset. `GET` returns recent runs.
- `generate_ai` drains at most **two** queued topics per invocation so one run cannot
  exceed the request timeout.

**`scheduled()` is not available.** vinext exports no scheduled handler (grep of the
installed package shows none), so a Cloudflare Cron Trigger would invoke a function that
does not exist. The `triggers` block was therefore removed; drive `/api/cron` from
cron-job.org, UptimeRobot or a GitHub Action. If a future vinext release adds
`scheduled()`, restore the three crons and dispatch on `event.cron`.

---

## 5. What was blocked (resolved 2026-11-11 — see §0; the checklist below is kept as the record)

No Cloudflare login or account ID existed in the original container, and interactive OAuth could
not run there. Everything below is scripted and ready — and was executed via the
Cloudflare MCP server on 2026-11-11.

### 5.1 Ordered checklist

```sh
# 1. Auth (once)
npx wrangler login                      # or export CLOUDFLARE_API_TOKEN

# 2. Create both bindings, then paste the ids into wrangler.jsonc
npx wrangler d1 create moscooltech-db
npx wrangler kv namespace create VINEXT_KV_CACHE

# 3. Schema + content
npx wrangler d1 migrations apply moscooltech-db --remote
npx wrangler d1 execute moscooltech-db --remote --file=db/seed.sql

# 4. Secrets (never commit)
npx wrangler secret put ADMIN_PASSWORD
npx wrangler secret put SESSION_SECRET          # openssl rand -hex 32
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put NEWSDATA_API_KEY
npx wrangler secret put AI_API_KEY
npx wrangler secret put CRON_SECRET

# 5. Deploy
sh scripts/cf-run.sh deploy
```

Non-secret vars (`SITE_URL`, `BUSINESS_*`, `GOOGLE_REVIEW_URL`, `AI_PROVIDER`,
`AI_MODEL`, `AI_BASE_URL`) belong in a `"vars"` block in `wrangler.jsonc`.

### 5.2 The `NEXT_PUBLIC_*` trap

`NEXT_PUBLIC_TURNSTILE_SITE_KEY` and `NEXT_PUBLIC_GA_MEASUREMENT_ID` are inlined at
**build** time. Setting them as Worker secrets does nothing — they must be present in the
build environment. The GitHub workflow reads them from repository **variables** for this
reason. If forms render without a Turnstile widget after deploy, this is why.

### 5.3 GitHub Actions

`.github/workflows/deploy.yml` exists but will fail until two repository secrets
(`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) and the two variables above are set.
Adding a token is the owner's decision, not an agent's.

### 5.4 What an MCP-capable agent can do that this one could not

With `cloudflare-bindings`, `cloudflare-observability` and `cloudflare-docs` attached:

| Task | Instead of |
| --- | --- |
| `d1_database_create`, list databases, read the real `database_id` | dashboard + copy/paste |
| `d1_database_query` to apply `migrations/0000_init.sql` / `db/seed.sql` and verify row counts | `wrangler d1 execute` by hand |
| `kv_namespace_create` for `VINEXT_KV_CACHE`, read the id | dashboard |
| Write both ids into `wrangler.jsonc` | manual edit |
| `list_workers` to confirm the Worker and live version | dashboard |
| `query_worker_logs` for 1101 CPU-limit errors, D1 errors, 5xx spikes | guessing from a blank page |
| `search_cloudflare_docs` for current Free limits, `run_worker_first`, Turnstile siteverify | web search |

Still needs a human even with MCP: **creating the Turnstile widget** (site key + secret
are issued in the dashboard) and **choosing the admin password**.

---

## 6. Known gaps

- **Typecheck is not clean.** `npm run typecheck` reports 40 errors (all pre-existing
  classes: Drizzle schema inference in `db/queries.ts`, missing ambient types for
  `cloudflare:workers` / `D1Database` / `KVNamespace` in `db/index.ts`, and the
  camelCase/snake_case mismatch in `lib/generate.ts`). The build ignores them
  (Rolldown does not typecheck) and the deployed Worker works. No file uses
  `@ts-nocheck` any more. Nothing this session added a new error.
- Cloudflare Web Analytics must be switched on in the dashboard; it is not a code change.
  GA4 is wired to `GA_MEASUREMENT_ID` but unverified in a browser.
- `AI_PROVIDER` is informational only — actual path selection in `lib/ai.ts` keys off
  the `AI` binding (present → Workers AI) falling back to `AI_API_KEY` (OpenAI shape).
- News `description` is rendered with `line-clamp-3`, which needs no plugin in Tailwind
  v4 but will silently do nothing if the utility is absent.

---

## 7. Environment quirks (proot / Android — will bite you)

The repo sits on Android shared storage, mounted **noexec**, and **cannot create
symlinks**.

- `npm install` in the repo fails on `node_modules/.bin`.
- Native addons (Rolldown, Lightning CSS) cannot be mapped from that path, so `npm run
  build` fails outside the wrapper.

| Path | Role |
| --- | --- |
| `~/storage/shared/work/moscooltech-next` | source of truth, git history |
| `/opt/node22` | Node 22 (system Node is 20; Cloudflare tooling needs ≥22) |
| `/opt/mt-build/moscooltech-next` | mirror where install/build/dev actually run |

Always `sh scripts/cf-run.sh install|dev|build|deploy`; scripts are invoked with `sh`
because the exec bit does not survive on this filesystem. On a normal Linux machine this
whole section is irrelevant — `npm ci && npm run build` works directly.

---

## 8. How to pick this up

1. ~~Follow §5.1 to create bindings and deploy~~ **Done 2026-11-11 — see §0.** The live
   checklist (public pages, contact form, admin, cron) was also exercised; §0's table
   has the results.
2. Remaining hands-on checks, if you want full coverage: exercise the admin flows in a
   browser (move a lead through statuses, add a note, save a post, fetch news, add a
   hand-written item, review the AI draft), and check GA4/Web Analytics in a browser.
3. Wire the schedule (§4.6) and confirm `job_runs` fills up.
4. Before any change ships: `sh scripts/cf-run.sh build`, then re-run
   `wrangler deploy --dry-run` and compare with §3.

### File map
```
app/                    public pages, admin area, API routes
components/             header, footer, cards, forms, turnstile, admin post form
db/                     schema, binding accessor, queries, seed data
lib/                    auth, rate-limit, turnstile, site, slug, news, ai, generate, jobs
migrations/0000_init.sql
scripts/                setup-env.sh, cf-run.sh, build-seed-sql.mjs
.github/workflows/      deploy.yml
wrangler.jsonc          bindings (real D1/KV ids, ai binding, vars), assets
vite.config.ts          vinext + cloudflare plugin + cache adapters (no build prerender)
```

### Verification commands
```sh
sh scripts/cf-run.sh build                    # 5 green phases
npx wrangler deploy --dry-run --config dist/server/wrangler.json   # bundle budget
```
