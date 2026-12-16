UPDATE "audiences" AS audience
SET
  "name" = form."title",
  "description" = 'Respondents to the "' || form."title" || '" form.',
  "updated_at" = now()
FROM "lead_forms" AS form
WHERE audience."owner_id" = form."owner_id"
  AND audience."name" = 'Responses - ' || form."slug"
  AND NOT EXISTS (
    SELECT 1
    FROM "audiences" AS existing
    WHERE existing."owner_id" = audience."owner_id"
      AND existing."name" = form."title"
      AND existing."id" <> audience."id"
  )
  AND NOT EXISTS (
    SELECT 1
    FROM "lead_forms" AS duplicate_form
    JOIN "audiences" AS duplicate_audience
      ON duplicate_audience."owner_id" = duplicate_form."owner_id"
     AND duplicate_audience."name" = 'Responses - ' || duplicate_form."slug"
    WHERE duplicate_form."owner_id" = form."owner_id"
      AND duplicate_form."title" = form."title"
      AND duplicate_audience."id" < audience."id"
  );
