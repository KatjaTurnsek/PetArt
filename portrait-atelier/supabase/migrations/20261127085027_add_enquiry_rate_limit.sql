
-- Portrait Atelier: enquiry submission rate limiting.
--
-- Records submission attempts using a pseudonymous
-- identifier, never a visitor's raw IP address.

CREATE TABLE public.portrait_enquiry_rate_limits (
  identity_hash TEXT NOT NULL,
  submission_key UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  PRIMARY KEY (identity_hash, submission_key),

  CONSTRAINT valid_identity_hash
    CHECK (identity_hash ~ '^[0-9a-f]{64}$')
);

CREATE INDEX portrait_enquiry_rate_limits_created_at_idx
  ON public.portrait_enquiry_rate_limits (created_at);

-- The browser must never access these records directly.

ALTER TABLE public.portrait_enquiry_rate_limits
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.portrait_enquiry_rate_limits
  FROM PUBLIC, anon, authenticated;

-- Atomically checks and records a submission attempt.
--
-- Maximum five distinct submissions per rolling hour,
-- per identity. Reusing an existing submission key
-- does not consume another allowance.

CREATE OR REPLACE FUNCTION public.reserve_enquiry_rate_limit(
  p_identity_hash TEXT,
  p_submission_key UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  recent_count INTEGER;
BEGIN
  IF p_identity_hash IS NULL
     OR p_identity_hash !~ '^[0-9a-f]{64}$'
     OR p_submission_key IS NULL THEN
    RAISE EXCEPTION 'Invalid rate limit parameters';
  END IF;

  -- Serialise requests belonging to the same identity.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_identity_hash, 0)
  );

  -- Legitimate retries do not count as new attempts.
  IF EXISTS (
    SELECT 1
    FROM public.portrait_enquiry_rate_limits
    WHERE identity_hash = p_identity_hash
      AND submission_key = p_submission_key
  ) THEN
    RETURN TRUE;
  END IF;

  SELECT COUNT(*)
  INTO recent_count
  FROM public.portrait_enquiry_rate_limits
  WHERE identity_hash = p_identity_hash
    AND created_at > now() - INTERVAL '1 hour';

  IF recent_count >= 5 THEN
    RETURN FALSE;
  END IF;

  INSERT INTO public.portrait_enquiry_rate_limits (
    identity_hash,
    submission_key
  )
  VALUES (
    p_identity_hash,
    p_submission_key
  );

  RETURN TRUE;
END;
$$;

-- Only the trusted backend may call this function.

REVOKE ALL ON FUNCTION public.reserve_enquiry_rate_limit(TEXT, UUID)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.reserve_enquiry_rate_limit(TEXT, UUID)
  TO service_role;
