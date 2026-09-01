UPDATE "iot_thing_model"
SET "type" = CASE "type"
    WHEN 'PROPERTY' THEN '1'
    WHEN 'EVENT' THEN '2'
    WHEN 'SERVICE' THEN '3'
    ELSE "type"
END
WHERE "type" IN ('PROPERTY', 'EVENT', 'SERVICE');
