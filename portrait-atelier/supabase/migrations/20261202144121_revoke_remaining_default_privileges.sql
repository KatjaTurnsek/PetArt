-- Portrait Atelier — Revoke remaining default table privileges.
--
-- Explicitly remove privileges not covered by the previous migration.

ALTER DEFAULT PRIVILEGES FOR ROLE postgres
IN SCHEMA public
REVOKE TRUNCATE, REFERENCES, TRIGGER, MAINTAIN
ON TABLES
FROM anon, authenticated, service_role;