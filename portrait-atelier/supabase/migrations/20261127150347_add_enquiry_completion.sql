
-- Portrait Atelier — Enquiry completion and email tracking.
--
-- An enquiry is complete only after the backend has
-- verified that all expected photographs were uploaded.

ALTER TABLE public.portrait_enquiries
  ADD COLUMN completed_at TIMESTAMPTZ,
  ADD COLUMN notification_sent_at TIMESTAMPTZ;

-- Find completed enquiries that have not yet
-- received a successful notification.
CREATE INDEX portrait_enquiries_pending_notification_idx
  ON public.portrait_enquiries (completed_at)
  WHERE completed_at IS NOT NULL
    AND notification_sent_at IS NULL;

-- A notification cannot be marked as sent
-- before the enquiry has been completed.
ALTER TABLE public.portrait_enquiries
  ADD CONSTRAINT notification_requires_completion
  CHECK (
    notification_sent_at IS NULL
    OR completed_at IS NOT NULL
  );
