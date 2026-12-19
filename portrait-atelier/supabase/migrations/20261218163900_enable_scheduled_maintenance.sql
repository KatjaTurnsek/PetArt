-- Portrait Atelier — Enable scheduled maintenance.
--
-- Enable database scheduling and HTTP requests
-- for automated backend maintenance.

CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE EXTENSION IF NOT EXISTS pg_net;