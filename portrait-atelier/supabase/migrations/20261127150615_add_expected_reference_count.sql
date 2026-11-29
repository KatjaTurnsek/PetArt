
-- Portrait Atelier — Expected reference photograph count.
--
-- Records how many photographs the customer selected
-- before the enquiry was submitted.
--
-- The completion function will compare this number
-- with successfully recorded uploads.

ALTER TABLE public.portrait_enquiries
  ADD COLUMN expected_reference_count INTEGER;

ALTER TABLE public.portrait_enquiries
  ADD CONSTRAINT valid_expected_reference_count
  CHECK (
    expected_reference_count IS NULL
    OR expected_reference_count BETWEEN 1 AND 20
  );

-- Existing test enquiries retain NULL because their
-- expected counts were not recorded at submission.
-- New enquiries will require a count through the API.
