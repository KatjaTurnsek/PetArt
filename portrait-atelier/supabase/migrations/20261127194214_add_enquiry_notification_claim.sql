
-- Portrait Atelier — Email notification claim system.
--
-- Only one backend worker can claim an enquiry at a time.
-- A claim expires so failed email attempts can be retried.

ALTER TABLE public.portrait_enquiries
  ADD COLUMN notification_claim_token UUID,
  ADD COLUMN notification_claim_expires_at TIMESTAMPTZ;

ALTER TABLE public.portrait_enquiries
  ADD CONSTRAINT notification_claim_fields_match
  CHECK (
    (notification_claim_token IS NULL AND notification_claim_expires_at IS NULL)
    OR
    (notification_claim_token IS NOT NULL AND notification_claim_expires_at IS NOT NULL)
  );

-- Claim an enquiry for notification.
-- Returns a unique claim token, or NULL if unavailable.

CREATE OR REPLACE FUNCTION public.claim_enquiry_notification(
  p_enquiry_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_claim_token UUID := gen_random_uuid();
BEGIN
  UPDATE public.portrait_enquiries
  SET
    notification_claim_token = v_claim_token,
    notification_claim_expires_at = NOW() + INTERVAL '5 minutes'
  WHERE id = p_enquiry_id
    AND completed_at IS NOT NULL
    AND notification_sent_at IS NULL
    AND (
      notification_claim_expires_at IS NULL
      OR notification_claim_expires_at <= NOW()
    );

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN v_claim_token;
END;
$$;

-- Record successful email submission to the SMTP server.
-- Only the worker holding the claim may mark it as sent.

CREATE OR REPLACE FUNCTION public.mark_enquiry_notification_sent(
  p_enquiry_id UUID,
  p_claim_token UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.portrait_enquiries
  SET
    notification_sent_at = NOW(),
    notification_claim_token = NULL,
    notification_claim_expires_at = NULL
  WHERE id = p_enquiry_id
    AND notification_claim_token = p_claim_token
    AND completed_at IS NOT NULL
    AND notification_sent_at IS NULL;

  RETURN FOUND;
END;
$$;

-- Release a claim if email delivery fails.
-- A worker cannot release another worker's claim.

CREATE OR REPLACE FUNCTION public.release_enquiry_notification(
  p_enquiry_id UUID,
  p_claim_token UUID
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.portrait_enquiries
  SET
    notification_claim_token = NULL,
    notification_claim_expires_at = NULL
  WHERE id = p_enquiry_id
    AND notification_claim_token = p_claim_token
    AND notification_sent_at IS NULL;

  RETURN FOUND;
END;
$$;

-- Restrict notification operations to trusted backend code.

REVOKE ALL ON FUNCTION public.claim_enquiry_notification(UUID)
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.mark_enquiry_notification_sent(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.release_enquiry_notification(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_enquiry_notification(UUID)
  TO service_role;

GRANT EXECUTE ON FUNCTION public.mark_enquiry_notification_sent(UUID, UUID)
  TO service_role;

GRANT EXECUTE ON FUNCTION public.release_enquiry_notification(UUID, UUID)
  TO service_role;
