ALTER TABLE quotes
  ADD COLUMN review_id uuid,
  ADD COLUMN review_digest text,
  ADD COLUMN decision text CHECK (decision IN ('Accepted', 'Declined')),
  ADD COLUMN decided_at timestamptz,
  ADD COLUMN respondent text,
  ADD CONSTRAINT quote_link_pair CHECK ((review_id IS NULL) = (review_digest IS NULL)),
  ADD CONSTRAINT quote_response_complete CHECK (
    (decision IS NULL) = (decided_at IS NULL) AND
    (decision IS NULL) = (respondent IS NULL)
  ),
  ADD CONSTRAINT quote_invoice_eligible CHECK (
    invoice IS NULL OR (review_id IS NULL AND decision IS DISTINCT FROM 'Declined')
  );
CREATE UNIQUE INDEX quote_review_lookup ON quotes(review_digest) WHERE review_digest IS NOT NULL;
