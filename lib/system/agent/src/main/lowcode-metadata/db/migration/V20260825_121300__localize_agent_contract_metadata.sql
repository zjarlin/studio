WITH localized AS MATERIALIZED (
    SELECT contract.id,
           localize_metadata_display_text(contract.operations) AS operations
    FROM lowcode_api_contract contract
    INNER JOIN library_feature feature ON feature.id = contract.feature_id
    INNER JOIN library_definition library ON library.id = feature.library_id
    WHERE library.spec ->> 'dependency' = '//studio/lib/system/agent'
)
UPDATE lowcode_api_contract contract
SET operations = localized.operations,
    update_time = TIMESTAMP '2026-08-25 12:13:00',
    version = contract.version + 1
FROM localized
WHERE contract.id = localized.id
  AND contract.operations IS DISTINCT FROM localized.operations;
