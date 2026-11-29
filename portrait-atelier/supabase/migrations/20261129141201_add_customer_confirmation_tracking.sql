
-- Portrait Atelier — Customer confirmation tracking.
--
-- Customer confirmations are tracked separately
-- from artist notifications.

ALTER TABLE public.portrait_enquiries
  ADD COLUMN customer_confirmation_sent_at TIMESTAMPTZ,
  ADD COLUMN customer_confirmation_claim_token UUID,
  ADD COLUMN customer_confirmation_claim_expires_at TIMESTAMPTZ;

ALTER TABLE public.portrait_enquiries
  ADD CONSTRAINT customer_confirmation_claim_fields_match
  CHECK (
    (
      customer_confirmation_claim_token IS NULL
      AND customer_confirmation_claim_expires_at IS NULL
    )
    OR
    (
      customer_confirmation_claim_token IS NOT NULL
      AND customer_confirmation_claim_expires_at IS NOT NULL
    )
  );

-- Reserve a confirmation for one backend worker.

CREATE OR REPLACE FUNCTION public.claim_customer_confirmation(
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
    customer_confirmation_claim_token = v_claim_token,
    customer_confirmation_claim_expires_at =
      NOW() + INTERVAL '5 minutes'
  WHERE id = p_enquiry_id
    AND completed_at IS NOT NULL
    AND customer_confirmation_sent_at IS NULL
    AND (
      customer_confirmation_claim_expires_at IS NULL
      OR customer_confirmation_claim_expires_at <= NOW()
    );

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  RETURN v_claim_token;
END;
$$;

-- Record successful submission to the SMTP server.

CREATE OR REPLACE FUNCTION public.mark_customer_confirmation_sent(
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
    customer_confirmation_sent_at = NOW(),
    customer_confirmation_claim_token = NULL,
    customer_confirmation_claim_expires_at = NULL
  WHERE id = p_enquiry_id
    AND customer_confirmation_claim_token = p_claim_token
    AND completed_at IS NOT NULL
    AND customer_confirmation_sent_at IS NULL;

  RETURN FOUND;
END;
$$;

-- Release a claim after a failed send attempt.

CREATE OR REPLACE FUNCTION public.release_customer_confirmation(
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
    customer_confirmation_claim_token = NULL,
    customer_confirmation_claim_expires_at = NULL
  WHERE id = p_enquiry_id
    AND customer_confirmation_claim_token = p_claim_token
    AND customer_confirmation_sent_at IS NULL;

  RETURN FOUND;
END;
$$;

-- Only trusted backend code can manage confirmations.

REVOKE ALL ON FUNCTION public.claim_customer_confirmation(UUID)
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.mark_customer_confirmation_sent(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.release_customer_confirmation(UUID, UUID)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.claim_customer_confirmation(UUID)
  TO service_role;

GRANT EXECUTE ON FUNCTION public.mark_customer_confirmation_sent(UUID, UUID)
  TO service_role;

GRANT EXECUTE ON FUNCTION public.release_customer_confirmation(UUID, UUID)
  TO service_role;
