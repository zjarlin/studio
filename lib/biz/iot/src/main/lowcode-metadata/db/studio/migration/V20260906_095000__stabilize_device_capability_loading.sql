UPDATE lowcode_model
SET entity_config = JSONB_SET(
        entity_config,
        '{formulaProperties}',
        (
            SELECT JSONB_AGG(
                CASE formula ->> 'propertyCode'
                    WHEN 'allProtocols' THEN formula || JSONB_BUILD_OBJECT(
                        'dependencies', JSONB_BUILD_ARRAY('product', 'protocols.id', 'protocols.protocolKey')
                    )
                    WHEN 'allTags' THEN formula || JSONB_BUILD_OBJECT(
                        'dependencies', JSONB_BUILD_ARRAY('product', 'tags.tagKey')
                    )
                    WHEN 'allThingModels' THEN formula || JSONB_BUILD_OBJECT(
                        'dependencies', JSONB_BUILD_ARRAY('product', 'thingModels.identifier', 'thingModels.type')
                    )
                    ELSE formula
                END
                ORDER BY ordinal
            )
            FROM JSONB_ARRAY_ELEMENTS(entity_config -> 'formulaProperties')
                WITH ORDINALITY AS formulas(formula, ordinal)
        ),
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-06 09:50:00',
    version = version + 1
WHERE model_code = 'iotDevice';
