-- =========================================================
-- Portrait Atelier — Independent cancellation rate limiting
-- =========================================================

BEGIN;

-- =========================================================
-- 1. Distinguish rate-limit operations
-- =========================================================

ALTER TABLE public.portrait_enquiry_rate_limits
ADD COLUMN operation TEXT NOT NULL DEFAULT 'submission';

ALTER TABLE public.portrait_enquiry_rate_limits
ADD CONSTRAINT valid_enquiry_rate_limit_operation
CHECK (
  operation IN ('submission', 'cancellation')
);

-- =========================================================
-- 2. Update the primary key
-- =========================================================

ALTER TABLE public.portrait_enquiry_rate_limits
DROP CONSTRAINT portrait_enquiry_rate_limits_pkey;

ALTER TABLE public.portrait_enquiry_rate_limits
ADD CONSTRAINT portrait_enquiry_rate_limits_pkey
PRIMARY KEY (
  identity_hash,
  operation,
  submission_key
);

-- =========================================================
-- 3. Optimise hourly rate-limit lookups
-- =========================================================

CREATE INDEX portrait_enquiry_rate_limits_lookup_idx
ON public.portrait_enquiry_rate_limits (
  identity_hash,
  operation,
  created_at
);

-- =========================================================
-- 4. Preserve existing submission rate limiting
-- =========================================================

CREATE OR REPLACE FUNCTION public.reserve_enquiry_rate_limit(
  p_identity_hash TEXT,
  p_submission_key UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  recent_count INTEGER;
BEGIN
  IF p_identity_hash IS NULL
    OR p_identity_hash !~ '^[0-9a-f]{64}$'
    OR p_submission_key IS NULL
  THEN
    RAISE EXCEPTION 'Invalid rate limit parameters';
  END IF;

  -- Serialise submission requests for this visitor.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'submission:' || p_identity_hash,
      0
    )
  );

  -- Legitimate retries do not consume another allowance.
  IF EXISTS (
    SELECT 1
    FROM public.portrait_enquiry_rate_limits
    WHERE identity_hash = p_identity_hash
      AND operation = 'submission'
      AND submission_key = p_submission_key
  ) THEN
    RETURN TRUE;
  END IF;

  SELECT COUNT(*)
  INTO recent_count
  FROM public.portrait_enquiry_rate_limits
  WHERE identity_hash = p_identity_hash
    AND operation = 'submission'
    AND created_at > NOW() - INTERVAL '1 hour';

  IF recent_count >= 5 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.portrait_enquiry_rate_limits (
    identity_hash,
    submission_key,
    operation
  )
  VALUES (
    p_identity_hash,
    p_submission_key,
    'submission'
  );

  RETURN TRUE;
END;
$function$;

-- =========================================================
-- 5. Independent cancellation rate limiting
-- =========================================================

CREATE OR REPLACE FUNCTION
public.reserve_cancellation_rate_limit(
  p_identity_hash TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  recent_count INTEGER;
BEGIN
  IF p_identity_hash IS NULL
    OR p_identity_hash !~ '^[0-9a-f]{64}$'
  THEN
    RAISE EXCEPTION 'Invalid rate limit identity';
  END IF;

  -- Serialise cancellation requests for this visitor.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      'cancellation:' || p_identity_hash,
      0
    )
  );

  -- Every cancellation attempt consumes an allowance.
  SELECT COUNT(*)
  INTO recent_count
  FROM public.portrait_enquiry_rate_limits
  WHERE identity_hash = p_identity_hash
    AND operation = 'cancellation'
    AND created_at > NOW() - INTERVAL '1 hour';

  IF recent_count >= 20 THEN
    RETURN FALSE;
  END IF;

  -- Generate an independent request identifier so
  -- repeated cancellation attempts are also counted.
  INSERT INTO public.portrait_enquiry_rate_limits (
    identity_hash,
    submission_key,
    operation
  )
  VALUES (
    p_identity_hash,
    pg_catalog.gen_random_uuid(),
    'cancellation'
  );

  RETURN TRUE;
END;
$function$;

-- =========================================================
-- 6. Restrict database function permissions
-- =========================================================

REVOKE ALL ON FUNCTION
public.reserve_enquiry_rate_limit(TEXT, UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.reserve_enquiry_rate_limit(TEXT, UUID)
TO service_role;

REVOKE ALL ON FUNCTION
public.reserve_cancellation_rate_limit(TEXT)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.reserve_cancellation_rate_limit(TEXT)
TO service_role;

COMMIT;