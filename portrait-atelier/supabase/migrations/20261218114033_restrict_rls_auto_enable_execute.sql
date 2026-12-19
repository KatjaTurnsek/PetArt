-- Restrict direct execution of the automatic RLS event-trigger function.
-- Preserve the existing function and automatic RLS protection.

REVOKE EXECUTE ON FUNCTION public.rls_auto_enable()
FROM PUBLIC, anon, authenticated;