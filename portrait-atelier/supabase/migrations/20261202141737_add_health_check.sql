-- Read-only health check for scheduled availability monitoring.
create or replace function public.health_check()
returns boolean
language sql
security invoker
set search_path = ''
as $$
  select true;
$$;

-- Restrict execution permissions.
revoke execute on function public.health_check()
from public, anon, authenticated;

-- Allow the scheduled health check using the publishable key.
grant execute on function public.health_check()
to anon;