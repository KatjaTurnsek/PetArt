-- Allow trusted server-side enquiry cleanup.
GRANT DELETE
ON TABLE public.portrait_enquiries
TO service_role;