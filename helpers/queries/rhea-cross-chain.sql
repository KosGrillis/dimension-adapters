-- RHEA Cross Chain routes swaps and bridges through NEAR Intents (1Click) and tags every intent with a referral.
-- 'volume' rows: tokens sold in RHEA-tagged token_diff entries, grouped by sold and bought token.
-- 'fee' rows: DIP4 transfers to RHEA fee accounts made inside a RHEA-tagged intent.
WITH readiness AS (
  SELECT EXISTS (
    SELECT 1 FROM near.logs WHERE block_date = DATE '{{day}}' + INTERVAL '1' DAY
  ) AS indexed
), intent_events AS (
  SELECT receipt_id, json_parse(substr(log, 12)) AS event
  FROM near.logs
  WHERE block_date = DATE '{{day}}'
    AND executor_account_id = 'intents.near'
    AND execution_status IN ('SUCCESS_VALUE', 'SUCCESS_RECEIPT_ID')
    AND log LIKE 'EVENT_JSON:%'
    AND (log LIKE '%1click-rhea%' OR {{fee_account_filter}})
), intent_entries AS (
  SELECT
    receipt_id,
    json_extract_scalar(event, '$.event') AS event_type,
    json_extract_scalar(entry, '$.intent_hash') AS intent_hash,
    entry
  FROM intent_events
  -- data is usually an array of entries, but some events (e.g. public_key_added) carry a single object
  CROSS JOIN UNNEST(COALESCE(
    TRY_CAST(json_extract(event, '$.data') AS ARRAY(JSON)),
    ARRAY[json_extract(event, '$.data')]
  )) AS entries(entry)
  WHERE json_extract_scalar(event, '$.standard') = 'dip4'
    AND json_extract_scalar(event, '$.event') IN ('token_diff', 'transfer')
), diffs AS (
  -- One intent can hold several token_diff entries (e.g. the main swap plus a small gas top-up on the
  -- destination chain), so every entry is its own swap.
  SELECT
    receipt_id,
    intent_hash,
    json_extract_scalar(entry, '$.referral') AS referral,
    CAST(json_extract(entry, '$.diff') AS MAP(VARCHAR, VARCHAR)) AS diff
  FROM intent_entries
  WHERE event_type = 'token_diff'
    AND intent_hash IS NOT NULL
    AND json_extract_scalar(entry, '$.referral') LIKE '1click-rhea%'
), volume AS (
  SELECT
    'volume' AS kind,
    sold.token AS token,
    -- NULL when the entry received several tokens: the adapters treat that as a swap
    CASE WHEN cardinality(bought) = 1 THEN bought[1] END AS bought_token,
    CAST(SUM(-CAST(sold.amount AS DECIMAL(38, 0))) AS VARCHAR) AS amount
  FROM (
    SELECT diff, map_keys(map_filter(diff, (token, amount) -> CAST(amount AS DECIMAL(38, 0)) > 0)) AS bought
    FROM diffs
    WHERE referral IN ({{volume_referrals}})
  )
  CROSS JOIN UNNEST(diff) AS sold(token, amount)
  WHERE CAST(sold.amount AS DECIMAL(38, 0)) < 0
    AND cardinality(bought) > 0
  GROUP BY 2, 3
), fee_intents AS (
  SELECT DISTINCT receipt_id, intent_hash
  FROM diffs
  WHERE referral IN ({{fee_referrals}})
), fees AS (
  -- DIP4 transfer only: the NEP-245 mt_transfer logs the same credit again.
  SELECT
    'fee' AS kind,
    tokens.token AS token,
    CAST(NULL AS VARCHAR) AS bought_token,
    CAST(SUM(CAST(tokens.amount AS DECIMAL(38, 0))) AS VARCHAR) AS amount
  FROM intent_entries e
  JOIN fee_intents f ON f.receipt_id = e.receipt_id AND f.intent_hash = e.intent_hash
  CROSS JOIN UNNEST(CAST(json_extract(e.entry, '$.tokens') AS MAP(VARCHAR, VARCHAR))) AS tokens(token, amount)
  WHERE e.event_type = 'transfer'
    AND json_extract_scalar(e.entry, '$.receiver_id') IN ({{fee_accounts}})
  GROUP BY 2
  HAVING SUM(CAST(tokens.amount AS DECIMAL(38, 0))) > 0
), results AS (
  SELECT * FROM volume
  UNION ALL
  SELECT * FROM fees
)
SELECT readiness.indexed, results.kind, results.token, results.bought_token, results.amount
FROM readiness
LEFT JOIN results ON readiness.indexed
