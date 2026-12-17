# search-index runbook

Owner: catalog team. Tier 2.

## Saturated (CPU high, queue growing)
1. Look for a running batch job (reindex, snapshot) in the logs.
2. Safe first step: pause the job (`jobctl pause <job>`). It resumes from its checkpoint.
3. Do not restart index nodes while the queue is high. It makes recovery slower.
