WITH localized_model AS MATERIALIZED (
    SELECT model.id,
           localize_metadata_display_text(model.entity_config) AS entity_config,
           localize_metadata_display_text(model.route_config) AS route_config
    FROM lowcode_model model
    INNER JOIN library_feature feature ON feature.id = model.feature_id
    INNER JOIN library_definition library ON library.id = feature.library_id
    WHERE library.spec ->> 'dependency' = '//studio/lib/system/file'
)
UPDATE lowcode_model model
SET entity_config = localized_model.entity_config,
    route_config = localized_model.route_config,
    update_time = TIMESTAMP '2026-08-25 12:14:00',
    version = model.version + 1
FROM localized_model
WHERE model.id = localized_model.id
  AND (
      model.entity_config IS DISTINCT FROM localized_model.entity_config
      OR model.route_config IS DISTINCT FROM localized_model.route_config
  );

WITH localized_contract AS MATERIALIZED (
    SELECT contract.id,
           localize_metadata_display_text(contract.operations) AS operations
    FROM lowcode_api_contract contract
    INNER JOIN library_feature feature ON feature.id = contract.feature_id
    INNER JOIN library_definition library ON library.id = feature.library_id
    WHERE library.spec ->> 'dependency' = '//studio/lib/system/file'
)
UPDATE lowcode_api_contract contract
SET operations = localized_contract.operations,
    update_time = TIMESTAMP '2026-08-25 12:14:00',
    version = contract.version + 1
FROM localized_contract
WHERE contract.id = localized_contract.id
  AND contract.operations IS DISTINCT FROM localized_contract.operations;
