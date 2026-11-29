
-- Portrait Atelier — Require composition previews for new enquiries.
--
-- Existing enquiries remain compatible.
-- New enquiries will explicitly require a composition preview
-- once the submit-enquiry endpoint is updated.

ALTER TABLE public.portrait_enquiries
ADD COLUMN composition_preview_required BOOLEAN
NOT NULL DEFAULT FALSE;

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
  v_preview_required BOOLEAN;
  v_uploaded_count INTEGER;
  v_preview_exists BOOLEAN;
BEGIN
  -- Lock the enquiry while checking and updating it.
  SELECT
    expected_reference_count,
    completed_at,
    composition_preview_required
  INTO
    v_expected_count,
    v_completed_at,
    v_preview_required
  FROM public.portrait_enquiries
  WHERE id = p_enquiry_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enquiry not found';
  END IF;

  -- Completed enquiries remain safe to retry.
  IF v_completed_at IS NOT NULL THEN
    RETURN TRUE;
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
    AND completed_at IS NULL;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.complete_portrait_enquiry(UUID)
FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.complete_portrait_enquiry(UUID)
TO service_role;
