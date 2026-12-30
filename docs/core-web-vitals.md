# Core Web Vitals in GA4

The [collector](../src/utils/web-vitals.ts) uses the existing Google tag and the [standard web-vitals library](https://github.com/GoogleChrome/web-vitals). The production [layout](../src/layouts/Layout.astro) enables it on the configured site origin when a GA4 measurement ID and canonical link are present. It needs no Cloudflare beacon, extra script request, Worker endpoint or new cookie.

## What counts as one visit

The browser measures the document across Swup visits. The event uses the entry page's title and URL without the query string or fragment. It does not attribute an interaction to an individual Swup route. The existing `page_view` events still track those routes separately. Restoring the document from the back-forward cache starts a fresh measurement at the restored route.

When the document becomes hidden, the collector queues one `web_vitals` event if any measurement has changed. It includes the latest available values and ratings. Returning to the tab and hiding it again without changes sends nothing. GA4 controls the actual delivery. Blocking analytics or closing a page before the tag loads can leave gaps.

| Value | Unit | Rating parameter | Good threshold |
| --- | --- | --- | --- |
| `lcp_ms` | Milliseconds, rounded | `lcp_rating` | ≤ 2,500 ms |
| `inp_ms` | Milliseconds, rounded | `inp_rating` | ≤ 200 ms |
| `cls_milli` | Layout shift score × 1,000, rounded | `cls_rating` | ≤ 0.1 before scaling |

Ratings (`good`, `needs-improvement`, `poor`) come from the library before rounding. Unsupported metrics are absent. In particular, a visit without a qualifying interaction has no INP. The first available metric's ID becomes `cwv_id` for that visit only. It lets reports group updates without storing a visitor identifier.

## Checking reports

1. In GA4 Realtime, select `web_vitals` under **Event count by Event name** to inspect the parameters received after a tab becomes hidden.
2. For a breakdown in Explore, [create event-scoped custom dimensions](https://support.google.com/analytics/answer/14239696?hl=en) for the three rating parameters if needed. Filter to `web_vitals` and break down event counts by device category and one rating at a time. Exclude missing values. Do not register the high-cardinality `cwv_id` as a dimension.
3. Event counts can include updates. For the [75th percentile](https://web.dev/articles/vitals) (p75), use the latest record per visit, not the average or the sum of the events.

## Optional p75 query

If [GA4 daily exports](https://support.google.com/analytics/answer/7029846?hl=en) are already available in BigQuery, replace the project and dataset in this GoogleSQL example. It covers the previous 28 complete calendar days in Japan. Adjust the time zone to match the property. The site never runs this query or creates an export.

```sql
WITH reports AS (
  SELECT
    device.category AS device_type,
    event_timestamp,
    batch_event_index,
    (SELECT value.string_value FROM UNNEST(event_params) WHERE key = 'cwv_id') AS visit_id,
    (SELECT COALESCE(value.int_value, value.double_value) FROM UNNEST(event_params) WHERE key = 'lcp_ms') AS lcp_ms,
    (SELECT COALESCE(value.int_value, value.double_value) FROM UNNEST(event_params) WHERE key = 'inp_ms') AS inp_ms,
    (SELECT COALESCE(value.int_value, value.double_value) FROM UNNEST(event_params) WHERE key = 'cls_milli') / 1000 AS cls
  FROM `your-project.analytics_123456789.events_*`
  WHERE event_name = 'web_vitals'
    AND _TABLE_SUFFIX BETWEEN FORMAT_DATE('%Y%m%d', CURRENT_DATE('Asia/Tokyo') - 28)
                          AND FORMAT_DATE('%Y%m%d', CURRENT_DATE('Asia/Tokyo') - 1)
), latest AS (
  SELECT * FROM reports
  WHERE visit_id IS NOT NULL
  QUALIFY ROW_NUMBER() OVER (
    PARTITION BY visit_id ORDER BY event_timestamp DESC, batch_event_index DESC
  ) = 1
)
SELECT DISTINCT
  device_type,
  COUNT(lcp_ms) OVER w AS lcp_samples,
  PERCENTILE_DISC(lcp_ms, 0.75) OVER w AS lcp_p75_ms,
  COUNT(inp_ms) OVER w AS inp_samples,
  PERCENTILE_DISC(inp_ms, 0.75) OVER w AS inp_p75_ms,
  COUNT(cls) OVER w AS cls_samples,
  PERCENTILE_DISC(cls, 0.75) OVER w AS cls_p75
FROM latest
WINDOW w AS (PARTITION BY device_type)
ORDER BY device_type;
```

Check the sample count for each metric. [PERCENTILE_DISC](https://cloud.google.com/bigquery/docs/reference/standard-sql/navigation_functions#percentile_disc) ignores nulls by default. Data from browsers that support different metrics may represent different groups of readers.
