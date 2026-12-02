-- Portrait Atelier — Harden default table privileges.
--
-- New application tables must receive explicit permissions
-- instead of inheriting unnecessary privileges.

ALTER DEFAULT PRIVILEGES FOR ROLE postgres
IN SCHEMA public
REVOKE ALL ON TABLES
FROM PUBLIC, anon, authenticated, service_role;