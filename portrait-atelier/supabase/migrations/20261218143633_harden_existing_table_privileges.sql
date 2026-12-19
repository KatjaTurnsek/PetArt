-- Portrait Atelier — Harden existing table privileges.
--
-- Remove unnecessary administrative privileges from the
-- backend service role while preserving application access.

REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
ON TABLE
  public.portrait_enquiries,
  public.portrait_reference_files,
  public.portrait_composition_previews,
  public.portrait_enquiry_rate_limits,
  public.portrait_cancelled_submissions
FROM service_role;