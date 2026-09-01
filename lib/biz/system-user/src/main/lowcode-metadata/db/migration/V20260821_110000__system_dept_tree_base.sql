UPDATE lowcode_model
SET entity_config = COALESCE(entity_config, '{}'::JSONB) || JSONB_BUILD_OBJECT(
        'baseMode', 'INHERITED',
        'baseModels', JSONB_BUILD_ARRAY('BASE_ENTITY'),
        'superTypes', JSONB_BUILD_ARRAY(
            'site.addzero.platform.persistence.model.BaseTreeNode<site.addzero.biz.system.user.generated.entity.SystemDept>'
        ),
        'inheritedRelationCodes', JSONB_BUILD_ARRAY('parent', 'children')
    ),
    update_time = TIMESTAMP '2026-08-21 11:00:00',
    version = version + 1
WHERE model_code = 'systemDept';
