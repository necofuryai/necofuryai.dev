# Bits reactions

The [Worker](../worker/index.ts) serves the reaction API in the `local` environment of [wrangler.jsonc](../wrangler.jsonc). The default Workers Builds target still serves static assets only. There is no production D1 binding or reaction UI in this change.

## Local development

Use the repository's pinned pnpm and Wrangler versions.

```sh
pnpm install --frozen-lockfile
pnpm check:worker
pnpm test:worker
pnpm build
pnpm dev:worker
```

- `check:worker` generates runtime and binding declarations under `.wrangler/` and uses the [Worker TypeScript configuration](../worker/tsconfig.json). Regenerate these after changing the bindings.
- `test:worker` runs the [migration](../migrations/0001_create_reactions.sql) and the real Worker against isolated fixtures on a random loopback port. It removes the temporary database on exit. It does not require a site build.
- `dev:worker` applies pending migrations to `.wrangler/local/state` and serves the current placeholder build over local HTTPS. The development certificate is self-signed. Rebuild and restart after editing manuscripts. The [launcher](../scripts/local-worker.mjs) uses local bindings, an isolated Wrangler home and an empty environment file. Run the site's usual build checks for changes to Astro.

The [catalog](../src/pages/api/bits/catalog.json.ts) contains the public originals' IDs, publication timestamps in milliseconds and tags. It is ordinary public build output. The Worker reads it through `ASSETS` and returns a 404 for direct API requests to that internal path. An unpublished Bit disappears from reads, writes and rankings. Republishing it with the same `bitId` restores its counts. The Worker never reads Markdown files or queries GitHub.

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

The local configuration budgets 30 write requests and 120 reads per minute per source address. The first PUT and its retry each use a request. The edge address is used only for throttling. It is never written to D1. [Rate limits are local to a Cloudflare location and approximate](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/). Visitors on a shared network can affect each other. These limits reduce abuse but cannot cap charges or guarantee one vote per person.

## Production activation

1. Confirm the target account, [Workers plan](https://developers.cloudflare.com/workers/platform/pricing/) and [D1 usage and storage allowances](https://developers.cloudflare.com/d1/platform/pricing/). Rankings aggregate matching rows on demand. Check actual rows read and written as usage grows.
2. With explicit authorization, provision a dedicated production D1 and apply the migration before enabling the API. Record the real binding ID through the project's configuration process. Do not deploy `env.local` or omit the production database ID. Wrangler can [automatically provision missing resources](https://developers.cloudflare.com/workers/wrangler/configuration/#automatic-provisioning).
3. Enable the Worker entry point and `ASSETS` binding on the production target. Use the same API-only routing patterns, the migrated `REACTIONS_DB` and two rate limit namespaces verified to be unused by other applications. Keep preview writes separate from production. Preserve the custom domain, trailing slash and localized 404 options. Check the bilingual privacy notices before enabling writes.
4. Release through Workers Builds. Verify static routes and the API on the deployed revision before connecting the UI. Never deploy a local placeholder build. To disable the API, restore the static-only configuration via Workers Builds. Retain the database and its data for recovery.
