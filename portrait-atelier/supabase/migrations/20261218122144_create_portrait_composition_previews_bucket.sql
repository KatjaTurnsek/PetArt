-- Create private storage for Portrait Atelier composition previews.
-- Match the existing local storage configuration.

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'portrait-composition-previews',
  'portrait-composition-previews',
  false,
  15728640,
  ARRAY['image/png']
)
ON CONFLICT (id) DO NOTHING;