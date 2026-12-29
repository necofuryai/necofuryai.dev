# Bits reactions

The [Worker](../worker/index.ts) handles `/api/bits` and `/api/bits/*` before static assets. Other paths keep the site's asset-first routing. The [production configuration](../wrangler.jsonc) binds `REACTIONS_DB` to `necofuryai-dev-bits-reactions` on `necofuryai.dev`. Local development and CI use a separate database and separate rate limit namespaces. The UI is opt-in at build time. Leave `PUBLIC_BITS_REACTIONS` unset on static deployments.

## Local development

Use the repository's pinned pnpm and Wrangler versions.

```sh
pnpm install --frozen-lockfile
pnpm check:worker
pnpm test:worker
PUBLIC_BITS_REACTIONS=true pnpm build
pnpm dev:worker
```

- `check:worker` generates runtime and binding declarations under `.wrangler/` and uses the [Worker TypeScript configuration](../worker/tsconfig.json). Regenerate these after changing the bindings.
- `test:worker` runs the [migration](../migrations/0001_create_reactions.sql) and the real Worker against isolated fixtures on a random loopback port. It removes the temporary database on exit. It does not require a site build.
- `dev:worker` applies pending migrations to `.wrangler/local/state` and serves the current placeholder build over local HTTPS. The development certificate is self-signed. Rebuild and restart after editing manuscripts. The [launcher](../scripts/local-worker.mjs) uses local bindings, an isolated Wrangler home and an empty environment file. Run the site's usual build checks for changes to Astro.

The [catalog](../src/pages/api/bits/catalog.json.ts) contains the public originals' IDs, publication timestamps in milliseconds and tags. It is ordinary public build output. The Worker reads it through `ASSETS` and returns a 404 for direct API requests to that internal path. An unpublished Bit disappears from reads, writes and rankings. Republishing it with the same `bitId` restores its counts. The Worker never reads Markdown files or queries GitHub.

## Reader experience

Open `/bits/` or `/en/bits/` on the local HTTPS server with at least one published original. The list and detail pages use the same [reaction bar](../src/components/bits/ReactionBar.svelte). Select an existing emoji or open the picker to choose any of the seven. A check mark identifies your reactions. Select one again to remove it. The picker supports the left and right arrow keys, Home, End and Escape.

The [list](../src/components/bits/BitFilters.svelte) fetches one batch for the visible page. With `?sort=popular`, it requests a ranked page first, then loads the matching counts and selections. A change to a reaction refreshes that ranking. Switching the tag display order alone does not change the ranking. Ordinary posts, drafts and builds without `PUBLIC_BITS_REACTIONS=true` make no reaction requests.

Pins affect only newest-first order, including the fallback when ranking fails. The list applies pins after filtering and before pagination, so the batch includes only visible threads. Neither the Worker catalog nor the ranking uses the pin flag.

If the API fails or the returned IDs disagree with the static page, the list removes the controls and offers a retry. It keeps the tags and page, falling back from reaction order to newest first. A retry reloads reactions without changing the current date order. Reading, expanding threads and sharing remain available. The [client](../src/utils/bits/bit-reactions.ts) never fills missing counts with zeros.

The browser tests in [bit-reactions.spec.ts](../tests/ui/bit-reactions.spec.ts) and [bit-ranking.spec.ts](../tests/ui/bit-ranking.spec.ts) supply local fixtures on the static preview, even when no Bits have been published. Use `pnpm dev:worker` to check the real cookie exchange and database.

## HTTP contract

All requests use the site's origin and the prefix `/api/bits`. API responses are private, non-cacheable JSON. Use the original's lowercase UUID in both languages. One reaction applies to the entire thread. The seven codes are defined in [reactions.ts](../src/constants/reactions.ts).

| Request | Result |
| --- | --- |
| `GET /reactions?ids=<id>,<id>` | `{ items }` in request order. Accepts 1–50 IDs and removes duplicates. Each item contains `id`, all seven `counts` including zeros and the visitor's `mine` array of codes. |
| `PUT /<id>/reactions/<emoji>` | Adds a reaction and returns the updated item. Repeated requests with the same cookie leave one row. |
| `DELETE /<id>/reactions/<emoji>` | Removes only this visitor's reaction and returns the updated item. A missing reaction or cookie leaves the counts unchanged. |
| `GET /ranking?tag=Go&tag=AWS&match=all&page=1` | `{ items: [{ id, count }], page, pageSize, total }`. Counts all seven codes, including `thumbs_down`. Filters all published originals before pagination, includes zeroes, then orders by count descending, publication time descending and ID ascending. |

Ranking uses the same repeated `tag` parameters as the list. The default is `match=any`. Page numbers start at 1. A page beyond the last result returns an empty array. Requests with query strings over 4096 characters return 414.

### First reaction and retries

Send bodyless same-origin writes with the browser's default same-origin credentials. The Worker checks `Origin` and rejects conflicting `Sec-Fetch-Site` values. There is no cross-origin API.

1. On the first valid PUT, the Worker returns 428 with `{"error":"cookie_required"}` and sets the `__Host-bits-visitor` cookie. It does not write to D1. Reading a page or a count never creates an identifier.
2. The client retries that PUT **once** after receiving the cookie. Serialize this exchange across cards so first-time requests cannot race. If the retry also returns 428, explain that cookies are needed and stop. Never read or copy the cookie in client JavaScript.
3. A successful PUT or DELETE returns the current item. Apply that response or refresh the batch after a network failure. Keep static content visible when reactions are unavailable. Do not represent missing counts as zero.

The cookie is host-only, Secure, HttpOnly, SameSite=Strict and expires after 365 days. D1 stores a per-Bit digest of the random cookie value, the Bit ID, the emoji code and a creation time in Unix seconds. A unique primary key prevents duplicates for that visitor and code. A [D1 batch](https://developers.cloudflare.com/d1/worker-api/d1-database/#batch) commits each change and the resulting counts together. There is no event history or automatic expiry of reaction rows. Clearing the cookie, using a different browser or letting the cookie expire makes previous reactions inaccessible to that visitor.

### Failure handling

Invalid input returns 400, disallowed origins 403, unknown posts or routes 404, unsupported methods 405. A mixed batch containing any unknown ID fails as a whole. Rate limiting returns 429 with `Retry-After: 60`. A missing or invalid catalog, rate limiter failure or D1 error returns 503. Error responses contain no stack traces or identifiers.

Both environments allow 30 write requests and 120 reads per minute per source address. The first PUT and its retry each use a request. The Worker uses the edge-provided address only for throttling and never writes it to D1. [Invocation logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/#invocation-logs) are disabled because the write URL includes the selected emoji and Bit ID. [Rate limits are local to a Cloudflare location and approximate](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). Visitors on a shared network can affect each other. These limits reduce abuse but cannot cap charges or guarantee one vote per person.

## Production releases

1. Check the deployed binding and the migration history in `d1_migrations` before applying new [migrations](../migrations/). The initial migration creates a single application table, `reactions`. Do not deploy `env.local` or point previews at production. Keep the explicit production database ID to avoid [automatic provisioning](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning).
2. Release through Workers Builds on `main`. Keep preview URLs and `workers.dev` disabled. Never deploy a local placeholder build.
3. [Production smoke](../.github/workflows/production-smoke.yml) checks public pages and expects HTTP 200 and JSON for `HEAD /api/bits/ranking`. With no published Bits the ranking is empty and skips D1. Verify the binding and database independently in that case.
4. To activate the UI after verifying the API, set the non-secret build variable `PUBLIC_BITS_REACTIONS=true` on the production trigger and rebuild the same revision. Changing the variable alone does not update static pages. To hide the UI, remove the variable and rebuild. To disable the API as well, restore the static-only configuration and its smoke checks through Workers Builds. Retain the database for recovery.

Rankings aggregate matching rows on demand. Monitor rows read and written against the account's [D1 allowances](https://developers.cloudflare.com/d1/platform/pricing/) and [Workers plan](https://developers.cloudflare.com/workers/platform/pricing/).
