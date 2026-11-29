
-- Portrait Atelier — Verify and complete an enquiry.
--
-- Completion is permitted only when the number of
-- recorded photograph uploads matches the expected count.
--
-- A row lock ensures concurrent completion requests
-- cannot update the enquiry independently.

CREATE OR REPLACE FUNCTION public.complete_portrait_enquiry(
  p_enquiry_id UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_expected_count INTEGER;
  v_completed_at TIMESTAMPTZ;
  v_uploaded_count INTEGER;
BEGIN
  -- Lock the enquiry while checking and updating it.
  SELECT
    expected_reference_count,
    completed_at
  INTO
    v_expected_count,
    v_completed_at
  FROM public.portrait_enquiries
  WHERE id = p_enquiry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enquiry not found';
  END IF;

  -- A previously completed enquiry is safe to retry.
  IF v_completed_at IS NOT NULL THEN
    RETURN TRUE;
  END IF;

  -- Older test enquiries have no expected count.
  IF v_expected_count IS NULL THEN
    RETURN FALSE;
  END IF;

  -- Count the successfully recorded photograph uploads.
  SELECT COUNT(*)::INTEGER
  INTO v_uploaded_count
  FROM public.portrait_reference_files
  WHERE enquiry_id = p_enquiry_id;

  -- Missing or unexpected uploads prevent completion.
  IF v_uploaded_count <> v_expected_count THEN
    RETURN FALSE;
  END IF;

  -- All expected uploads are recorded.
  UPDATE public.portrait_enquiries
  SET completed_at = NOW()
  WHERE id = p_enquiry_id
    AND completed_at IS NULL;

  RETURN TRUE;
END;
$$;

-- Only trusted backend code may execute this function.
REVOKE ALL ON FUNCTION public.complete_portrait_enquiry(UUID)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.complete_portrait_enquiry(UUID)
  TO service_role;
