-- =========================================================
-- Portrait Atelier — Submission cancellation race protection
-- =========================================================

BEGIN;

-- =========================================================
-- 1. Record cancelled submission credentials
-- =========================================================

CREATE TABLE public.portrait_cancelled_submissions (
  submission_key UUID NOT NULL,
  upload_token_hash TEXT NOT NULL,
  cancelled_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  PRIMARY KEY (submission_key, upload_token_hash),

  CONSTRAINT valid_cancelled_submission_token_hash
  CHECK (
    upload_token_hash ~ '^[0-9a-f]{64}$'
  )
);

-- This table must never be directly accessible to customers.
ALTER TABLE public.portrait_cancelled_submissions
ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE
public.portrait_cancelled_submissions
FROM PUBLIC, anon, authenticated;

-- =========================================================
-- 2. Shared transaction-level submission lock
-- =========================================================

CREATE OR REPLACE FUNCTION public.lock_portrait_submission(
  p_submission_key UUID
)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      p_submission_key::TEXT,
      0
    )
  );
END;
$function$;

-- =========================================================
-- 3. Prevent creation of cancelled submissions
-- =========================================================

CREATE OR REPLACE FUNCTION
public.guard_portrait_enquiry_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  -- Preserve compatibility with enquiries that do not
  -- use the Atelier submission process.
  IF NEW.submission_key IS NULL THEN
    RETURN NEW;
  END IF;

  -- Acquire the same transaction lock used by cancellation.
  PERFORM public.lock_portrait_submission(
    NEW.submission_key
  );

  -- Reject a submission if its exact credentials have
  -- already been cancelled.
  IF EXISTS (
    SELECT 1
    FROM public.portrait_cancelled_submissions
    WHERE submission_key = NEW.submission_key
      AND upload_token_hash = NEW.upload_token_hash
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'SUBMISSION_CANCELLED';
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER guard_portrait_enquiry_before_insert
BEFORE INSERT
ON public.portrait_enquiries
FOR EACH ROW
EXECUTE FUNCTION public.guard_portrait_enquiry_insert();

-- =========================================================
-- 4. Update secure enquiry cancellation
-- =========================================================

CREATE OR REPLACE FUNCTION public.cancel_portrait_enquiry(
  p_submission_key UUID,
  p_upload_token_hash TEXT
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_enquiry_id UUID;
  v_token_hash TEXT;
  v_completed_at TIMESTAMPTZ;
  v_cancelled_at TIMESTAMPTZ;
BEGIN
  -- Validate the provided credentials.
  IF p_submission_key IS NULL
    OR p_upload_token_hash IS NULL
    OR p_upload_token_hash !~ '^[0-9a-f]{64}$'
  THEN
    RETURN 'unauthorised';
  END IF;

  -- Synchronise cancellation with enquiry creation.
  PERFORM public.lock_portrait_submission(
    p_submission_key
  );

  -- Lock any existing enquiry while inspecting its state.
  SELECT
    id,
    upload_token_hash,
    completed_at,
    cancelled_at
  INTO
    v_enquiry_id,
    v_token_hash,
    v_completed_at,
    v_cancelled_at
  FROM public.portrait_enquiries
  WHERE submission_key = p_submission_key
  FOR UPDATE;

  -- The original submission might not have arrived yet.
  -- Record its cancellation to prevent future creation.
  IF NOT FOUND THEN
    INSERT INTO public.portrait_cancelled_submissions (
      submission_key,
      upload_token_hash
    )
    VALUES (
      p_submission_key,
      p_upload_token_hash
    )
    ON CONFLICT (
      submission_key,
      upload_token_hash
    )
    DO NOTHING;

    RETURN 'cancelled';
  END IF;

  -- A submission key alone is not sufficient.
  IF v_token_hash IS DISTINCT FROM p_upload_token_hash THEN
    RETURN 'unauthorised';
  END IF;

  -- Completed enquiries must never be cancelled.
  IF v_completed_at IS NOT NULL THEN
    RETURN 'already_completed';
  END IF;

  -- Record the cancellation independently of the enquiry.
  INSERT INTO public.portrait_cancelled_submissions (
    submission_key,
    upload_token_hash
  )
  VALUES (
    p_submission_key,
    p_upload_token_hash
  )
  ON CONFLICT (
    submission_key,
    upload_token_hash
  )
  DO NOTHING;

  -- Repeated cancellation requests remain safe.
  IF v_cancelled_at IS NOT NULL THEN
    RETURN 'already_cancelled';
  END IF;

  -- Cancel the unfinished enquiry and revoke upload access.
  UPDATE public.portrait_enquiries
  SET
    status = 'cancelled',
    cancelled_at = NOW(),
    upload_expires_at = NOW()
  WHERE id = v_enquiry_id;

  RETURN 'cancelled';
END;
$function$;

-- =========================================================
-- 5. Restrict function permissions
-- =========================================================

REVOKE ALL ON FUNCTION
public.lock_portrait_submission(UUID)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
public.guard_portrait_enquiry_insert()
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
public.cancel_portrait_enquiry(UUID, TEXT)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.cancel_portrait_enquiry(UUID, TEXT)
TO service_role;

COMMIT;