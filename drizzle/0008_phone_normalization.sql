-- Rewrite stored phone numbers to the international form (0300... becomes 92300...), matching normalizePhone().
-- Where another customer already holds that form, the row is left as it is: nothing is merged or deleted.
WITH step AS (
  SELECT id, created_at, phone_normalized AS old,
    CASE
      WHEN phone_normalized LIKE '00%' THEN substr(phone_normalized, 3)
      WHEN phone_normalized ~ '^0[0-9]{9,10}$' THEN '92' || substr(phone_normalized, 2)
      ELSE phone_normalized
    END AS n
  FROM customers
), wanted AS (
  SELECT id, created_at, old, regexp_replace(n, '^920(3[0-9]{9})$', '92\1') AS new FROM step
), pick AS (
  SELECT DISTINCT ON (new) id, new FROM wanted w
  WHERE new <> old AND NOT EXISTS (SELECT 1 FROM customers c WHERE c.phone_normalized = w.new)
  ORDER BY new, created_at
)
UPDATE customers SET phone_normalized = pick.new FROM pick WHERE customers.id = pick.id;
