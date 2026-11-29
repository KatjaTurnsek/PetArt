
-- Portrait Atelier — Composition previews.
--
-- Stores one rendered composition preview per enquiry.
-- Original reference photographs remain separate.

CREATE TABLE public.portrait_composition_previews (
  enquiry_id UUID PRIMARY KEY
    REFERENCES public.portrait_enquiries(id)
    ON DELETE CASCADE,

  storage_path TEXT NOT NULL UNIQUE,

  content_type TEXT NOT NULL
    CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),

  file_size INTEGER NOT NULL
    CHECK (file_size > 0 AND file_size <= 5242880),

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Keep preview metadata private.
ALTER TABLE public.portrait_composition_previews
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.portrait_composition_previews
  FROM anon, authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE
  ON TABLE public.portrait_composition_previews
  TO service_role;

-- Use the existing private portrait-references bucket.
-- Preview files will have a separate path:
--
--   {enquiry_id}/composition-preview.webp
--
-- This does not affect reference photograph counts.
