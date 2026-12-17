# search-api runbook

Owner: catalog team. Tier 2: search is slow or empty, checkout still works.

## High latency
1. Check search-index first. Most search-api latency comes from the index, not from search-api.
2. If a deploy happened, compare its time with when latency started. A deploy hours before the jump is rarely the cause.
3. If search-index is saturated by a batch job such as a reindex, pause the job (`jobctl pause <job>`), let the queue drain, and resume off-peak. Do not roll back search-api for this.
