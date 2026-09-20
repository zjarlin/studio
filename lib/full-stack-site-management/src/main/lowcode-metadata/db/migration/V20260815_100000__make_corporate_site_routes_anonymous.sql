-- Corporate site routes are intentionally public. Authentication can be supplied
-- by a host-specific gateway or management adapter when a deployment requires it.
UPDATE lowcode_route_binding
SET route_config = jsonb_set(route_config, '{authenticated}', 'false'::JSONB, true),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-15 10:00:00'
WHERE target_module = ':lib:biz:offcial'
  AND route_config ->> 'path' LIKE '/site/%';

UPDATE lowcode_api_contract contract
SET operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'path' LIKE '/api/public/%' THEN
                    jsonb_set(
                        jsonb_set(operation, '{authenticated}', 'false'::JSONB, true),
                        '{permission}',
                        'null'::JSONB,
                        true
                    )
                ELSE operation
            END
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-15 10:00:00'
WHERE target_module = ':lib:biz:offcial';
