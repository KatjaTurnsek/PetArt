-- Allow server-side maintenance of temporary enquiry records.

GRANT SELECT, DELETE
ON TABLE public.portrait_enquiry_rate_limits
TO service_role;

GRANT SELECT, DELETE
ON TABLE public.portrait_cancelled_submissions
TO service_role;