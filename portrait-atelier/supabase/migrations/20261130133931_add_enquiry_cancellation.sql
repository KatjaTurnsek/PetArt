-- =========================================================
-- Portrait Atelier — Safe enquiry cancellation
-- =========================================================

BEGIN;

-- =========================================================
-- 1. Extend the enquiry status constraint
-- =========================================================

ALTER TABLE public.portrait_enquiries
DROP CONSTRAINT portrait_enquiries_status_check;

ALTER TABLE public.portrait_enquiries
ADD CONSTRAINT portrait_enquiries_status_check
CHECK (
  status IN (
    'new',
    'reviewing',
    'replied',
    'closed',
    'cancelled'
  )
);

-- =========================================================
-- 2. Record cancellation timestamps
-- =========================================================

ALTER TABLE public.portrait_enquiries
ADD COLUMN cancelled_at TIMESTAMPTZ;

ALTER TABLE public.portrait_enquiries
ADD CONSTRAINT cancelled_enquiry_requires_timestamp
CHECK (
  (status = 'cancelled' AND cancelled_at IS NOT NULL)
  OR
  (status <> 'cancelled' AND cancelled_at IS NULL)
);

ALTER TABLE public.portrait_enquiries
ADD CONSTRAINT cancelled_enquiry_cannot_be_completed
CHECK (
  cancelled_at IS NULL
  OR completed_at IS NULL
);

-- =========================================================
-- 3. Secure enquiry cancellation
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

  -- Lock the same enquiry row used by the
  -- completion function.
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

  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;

  -- A submission key alone is not sufficient.
  IF v_token_hash IS DISTINCT FROM p_upload_token_hash THEN
    RETURN 'unauthorised';
  END IF;

  -- Completed enquiries must never be cancelled
  -- through submission recovery.
  IF v_completed_at IS NOT NULL THEN
    RETURN 'already_completed';
  END IF;

  -- Repeated cancellation requests remain safe.
  IF v_cancelled_at IS NOT NULL THEN
    RETURN 'already_cancelled';
  END IF;

  -- Cancel the unfinished enquiry and revoke
  -- its upload permission.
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
-- 4. Update enquiry completion safeguards
-- =========================================================

CREATE OR REPLACE FUNCTION public.complete_portrait_enquiry(
  p_enquiry_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_expected_count INTEGER;
  v_completed_at TIMESTAMPTZ;
  v_cancelled_at TIMESTAMPTZ;
  v_upload_expires_at TIMESTAMPTZ;
  v_preview_required BOOLEAN;
  v_uploaded_count INTEGER;
  v_preview_exists BOOLEAN;
BEGIN
  -- Lock the enquiry while checking and updating it.
  SELECT
    expected_reference_count,
    completed_at,
    cancelled_at,
    upload_expires_at,
    composition_preview_required
  INTO
    v_expected_count,
    v_completed_at,
    v_cancelled_at,
    v_upload_expires_at,
    v_preview_required
  FROM public.portrait_enquiries
  WHERE id = p_enquiry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enquiry not found';
  END IF;

  -- Cancelled enquiries cannot be completed.
  IF v_cancelled_at IS NOT NULL THEN
    RETURN FALSE;
  END IF;

  -- Completed enquiries remain safe to retry.
  IF v_completed_at IS NOT NULL THEN
    RETURN TRUE;
  END IF;

  -- Expired upload permissions cannot be used
  -- to complete an unfinished enquiry.
  IF v_upload_expires_at IS NULL
    OR v_upload_expires_at <= clock_timestamp()
  THEN
    RETURN FALSE;
  END IF;

  IF v_expected_count IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Verify original reference photographs.
  SELECT COUNT(*)::INTEGER
  INTO v_uploaded_count
  FROM public.portrait_reference_files
  WHERE enquiry_id = p_enquiry_id;

  IF v_uploaded_count <> v_expected_count THEN
    RETURN FALSE;
  END IF;

  -- Verify composition preview independently.
  IF v_preview_required THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.portrait_composition_previews
      WHERE enquiry_id = p_enquiry_id
    )
    INTO v_preview_exists;

    IF NOT v_preview_exists THEN
      RETURN FALSE;
    END IF;
  END IF;

  -- All required uploads have been recorded.
  UPDATE public.portrait_enquiries
  SET completed_at = NOW()
  WHERE id = p_enquiry_id
    AND completed_at IS NULL
    AND cancelled_at IS NULL;

  RETURN TRUE;
END;
$function$;

-- =========================================================
-- 5. Restrict function permissions
-- =========================================================

REVOKE ALL ON FUNCTION
public.cancel_portrait_enquiry(UUID, TEXT)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.cancel_portrait_enquiry(UUID, TEXT)
TO service_role;

REVOKE ALL ON FUNCTION
public.complete_portrait_enquiry(UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
public.complete_portrait_enquiry(UUID)
TO service_role;

COMMIT;