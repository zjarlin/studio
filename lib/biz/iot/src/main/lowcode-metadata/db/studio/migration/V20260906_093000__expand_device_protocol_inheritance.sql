UPDATE lowcode_model
SET entity_config = JSONB_SET(
        entity_config,
        '{formulaProperties}',
        (
            SELECT JSONB_AGG(
                CASE
                    WHEN formula ->> 'propertyCode' = 'allProtocols' THEN
                        formula || JSONB_BUILD_OBJECT(
                            'expression', 'site.addzero.biz.iot.thing.mergeProtocols(listOfNotNull(product?.protocol) + product?.protocols.orEmpty(), protocols)',
                            'dependencies', JSONB_BUILD_ARRAY(
                                'product.protocol.id',
                                'product.protocol.protocolKey',
                                'product.protocols.id',
                                'product.protocols.protocolKey',
                                'protocols.id',
                                'protocols.protocolKey'
                            )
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
    route_config = JSONB_SET(
        route_config,
        '{fetchPaths}',
        ((route_config -> 'fetchPaths') - 'product.allProtocols.*') ||
            '["product.protocol.protocolKey","product.protocols.*"]'::JSONB,
        TRUE
    ),
    update_time = TIMESTAMP '2026-09-06 09:30:00',
    version = version + 1
WHERE model_code = 'iotDevice';
