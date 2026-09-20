WITH field_text(model_code, property_code, label) AS (
    VALUES
        ('iotDevice', 'config', '协议连接配置'),
        ('iotDevice', 'displayConfig', '二维或三维展示配置'),
        ('iotRepairTaskRecord', 'deleted', '逻辑删除标记'),
        ('iotRepairTaskRecord', 'handleContent', '处理内容'),
        ('iotRepairTaskRecord', 'handleFileIds', '处理文件编号 JSON'),
        ('iotRepairTaskRecord', 'handleTime', '处理时间'),
        ('iotRepairTaskRecord', 'remark', '备注'),
        ('iotRepairTaskRecord', 'repairImages', '维修图片 JSON 数组'),
        ('iotRepairTaskRecord', 'status', '处理状态编码'),
        ('iotRepairTaskRecord', 'tenantId', '租户编号')
), relation_text(model_code, property_code, label) AS (
    VALUES
        ('iotDevice', 'area', '所属地区'),
        ('iotDevice', 'categories', '设备分类'),
        ('iotDevice', 'childrenRelations', '指向当前设备的关系'),
        ('iotDevice', 'parentRelations', '从当前设备出发的关系'),
        ('iotDevice', 'product', '所属产品'),
        ('iotDevice', 'project', '所属项目'),
        ('iotDeviceCategory', 'children', '子分类'),
        ('iotDeviceCategory', 'devices', '分类下的设备'),
        ('iotDeviceCategory', 'parent', '父分类'),
        ('iotDeviceCommandLog', 'device', '目标设备'),
        ('iotDeviceCommandLog', 'thingModel', '目标物模型'),
        ('iotDeviceEvent', 'device', '关联设备'),
        ('iotDeviceRelation', 'fromDevice', '起始设备'),
        ('iotDeviceRelation', 'toDevice', '目标设备'),
        ('iotFaultAlarm', 'device', '关联 IoT 设备'),
        ('iotFaultAlarm', 'processor', '处理人'),
        ('iotMaintenancePlan', 'device', '需要保养的设备'),
        ('iotMaintenancePlan', 'tasks', '已生成的保养任务'),
        ('iotMaintenanceTask', 'completedBy', '完成保养的用户'),
        ('iotMaintenanceTask', 'maintenancePlan', '所属保养计划'),
        ('iotMaintenanceTask', 'startedBy', '实际开始保养的用户'),
        ('iotMalfunction', 'repairTasks', '本次故障上报生成的维修任务'),
        ('iotMalfunction', 'reportUser', '上报人'),
        ('iotPatrolPlan', 'device', '设备'),
        ('iotPatrolPlan', 'project', '项目'),
        ('iotPatrolPlan', 'route', '巡检路线'),
        ('iotPatrolPoint', 'routes', '关联的巡检路线'),
        ('iotPatrolTask', 'patrolPlan', '巡检计划'),
        ('iotPatrolTask', 'patrolPoints', '本次任务需要巡检的点位'),
        ('iotPatrolTask', 'patrolRoute', '巡检路线'),
        ('iotPatrolTask', 'project', '项目'),
        ('iotProduct', 'category', '产品分类'),
        ('iotProduct', 'devices', '产品下的设备'),
        ('iotProduct', 'project', '所属项目'),
        ('iotProduct', 'protocol', '接入协议'),
        ('iotProductCategory', 'children', '子分类'),
        ('iotProductCategory', 'parent', '父分类'),
        ('iotProductCategory', 'products', '分类下的产品'),
        ('iotRepairTask', 'malfunction', '故障上报来源'),
        ('iotRepairTask', 'repairRecords', '维修处理记录'),
        ('iotRepairTaskRecord', 'operator', '操作人员'),
        ('iotRepairTaskRecord', 'repairTask', '维修任务'),
        ('iotThresholdConfig', 'deviceTypeDO', '应用阈值规则的设备'),
        ('powerFaultPrediction', 'device', '关联 IoT 设备'),
        ('powerFaultPrediction', 'processor', '处理人')
), entity_property_text(model_code, collection_name, property_code, label, description) AS (
    VALUES
        ('iotDevice', 'transientProperties', 'categoryBreadcrumbs', '设备分类面包屑', '设备分类面包屑。'),
        ('iotDevice', 'transientProperties', 'deviceThreeColor', '设备三色灯状态', '设备三色灯状态。'),
        ('iotDevice', 'transientProperties', 'deviceWorkStatus', '设备运行状态', '设备运行状态。'),
        ('iotDevice', 'transientProperties', 'thingValues', '设备当前物模型属性值', '设备当前物模型属性值。'),
        ('iotProduct', 'formulaProperties', 'deviceCount', '设备数量', '设备数量。'),
        ('iotProduct', 'transientProperties', 'driverBindStatus', '驱动绑定状态', '驱动绑定状态。')
), route_property_text(model_code, property_code, description) AS (
    SELECT model_code, property_code, label
    FROM field_text
    UNION ALL
    SELECT model_code, property_code, label
    FROM relation_text
    UNION ALL
    SELECT model_code, property_code, description
    FROM entity_property_text
), target_models AS (
    SELECT model.id, model.model_code
    FROM lowcode_model model
    JOIN library_feature feature ON feature.id = model.feature_id
    JOIN library_definition library ON library.id = feature.library_id
    WHERE model.status = 1
      AND library.spec ->> 'dependency' = '//lib/biz/iot'
), updated_fields AS (
    UPDATE lowcode_field field
    SET label = translation.label,
        update_time = TIMESTAMP '2026-08-25 12:00:00'
    FROM target_models target
    JOIN field_text translation ON translation.model_code = target.model_code
    WHERE field.model_id = target.id
      AND field.field_code = translation.property_code
    RETURNING field.id
), updated_relations AS (
    UPDATE lowcode_relation relation
    SET label = translation.label,
        update_time = TIMESTAMP '2026-08-25 12:00:00'
    FROM target_models target
    JOIN relation_text translation ON translation.model_code = target.model_code
    WHERE relation.model_id = target.id
      AND relation.relation_code = translation.property_code
    RETURNING relation.id
), localized_entity_transients AS (
    SELECT model.id,
           model.model_code,
           CASE
               WHEN model.entity_config ? 'transientProperties' THEN JSONB_SET(
                   model.entity_config,
                   '{transientProperties}',
                   COALESCE((
                       SELECT JSONB_AGG(
                           CASE
                               WHEN translation.property_code IS NULL THEN property.value
                               ELSE property.value || JSONB_BUILD_OBJECT(
                                   'label', translation.label,
                                   'description', translation.description
                               )
                           END
                           ORDER BY property.ordinality
                       )
                       FROM JSONB_ARRAY_ELEMENTS(model.entity_config -> 'transientProperties')
                            WITH ORDINALITY AS property(value, ordinality)
                       LEFT JOIN entity_property_text translation
                         ON translation.model_code = model.model_code
                        AND translation.collection_name = 'transientProperties'
                        AND translation.property_code = property.value ->> 'propertyCode'
                   ), '[]'::JSONB),
                   TRUE
               )
               ELSE model.entity_config
           END AS entity_config
    FROM target_models target
    JOIN lowcode_model model ON model.id = target.id
    WHERE EXISTS (
        SELECT 1
        FROM entity_property_text translation
        WHERE translation.model_code = model.model_code
    )
), localized_entity_configs AS (
    SELECT localized.id,
           CASE
               WHEN localized.entity_config ? 'formulaProperties' THEN JSONB_SET(
                   localized.entity_config,
                   '{formulaProperties}',
                   COALESCE((
                       SELECT JSONB_AGG(
                           CASE
                               WHEN translation.property_code IS NULL THEN property.value
                               ELSE property.value || JSONB_BUILD_OBJECT(
                                   'label', translation.label,
                                   'description', translation.description
                               )
                           END
                           ORDER BY property.ordinality
                       )
                       FROM JSONB_ARRAY_ELEMENTS(localized.entity_config -> 'formulaProperties')
                            WITH ORDINALITY AS property(value, ordinality)
                       LEFT JOIN entity_property_text translation
                         ON translation.model_code = localized.model_code
                        AND translation.collection_name = 'formulaProperties'
                        AND translation.property_code = property.value ->> 'propertyCode'
                   ), '[]'::JSONB),
                   TRUE
               )
               ELSE localized.entity_config
           END AS entity_config
    FROM localized_entity_transients localized
), localized_route_properties AS (
    SELECT model.id,
           model.model_code,
           CASE
               WHEN model.route_config ? 'properties' THEN JSONB_SET(
                   model.route_config,
                   '{properties}',
                   COALESCE((
                       SELECT JSONB_AGG(
                           CASE
                               WHEN translation.property_code IS NULL THEN property.value
                               ELSE JSONB_SET(
                                   property.value,
                                   '{description}',
                                   TO_JSONB(translation.description),
                                   TRUE
                               )
                           END
                           ORDER BY property.ordinality
                       )
                       FROM JSONB_ARRAY_ELEMENTS(model.route_config -> 'properties')
                            WITH ORDINALITY AS property(value, ordinality)
                       LEFT JOIN route_property_text translation
                         ON translation.model_code = model.model_code
                        AND translation.property_code = property.value ->> 'name'
                   ), '[]'::JSONB),
                   TRUE
               )
               ELSE model.route_config
           END AS route_config
    FROM target_models target
    JOIN lowcode_model model ON model.id = target.id
    WHERE model.route_config IS NOT NULL
      AND EXISTS (
          SELECT 1
          FROM route_property_text translation
          WHERE translation.model_code = model.model_code
      )
), localized_route_configs AS (
    SELECT localized.id,
           CASE
               WHEN localized.route_config ? 'queryFields' THEN JSONB_SET(
                   localized.route_config,
                   '{queryFields}',
                   COALESCE((
                       SELECT JSONB_AGG(
                           CASE
                               WHEN translation.property_code IS NULL THEN query_field.value
                               ELSE JSONB_SET(
                                   query_field.value,
                                   '{description}',
                                   TO_JSONB(translation.description),
                                   TRUE
                               )
                           END
                           ORDER BY query_field.ordinality
                       )
                       FROM JSONB_ARRAY_ELEMENTS(localized.route_config -> 'queryFields')
                            WITH ORDINALITY AS query_field(value, ordinality)
                       LEFT JOIN route_property_text translation
                         ON translation.model_code = localized.model_code
                        AND translation.property_code = query_field.value ->> 'propertyName'
                   ), '[]'::JSONB),
                   TRUE
               )
               ELSE localized.route_config
           END AS route_config
    FROM localized_route_properties localized
), localized_models AS (
    SELECT target.id,
           COALESCE(entity.entity_config, model.entity_config) AS entity_config,
           COALESCE(route.route_config, model.route_config) AS route_config
    FROM target_models target
    JOIN lowcode_model model ON model.id = target.id
    LEFT JOIN localized_entity_configs entity ON entity.id = target.id
    LEFT JOIN localized_route_configs route ON route.id = target.id
    WHERE entity.id IS NOT NULL OR route.id IS NOT NULL
), updated_models AS (
    UPDATE lowcode_model model
    SET entity_config = localized.entity_config,
        route_config = localized.route_config,
        update_time = TIMESTAMP '2026-08-25 12:00:00',
        version = model.version + 1
    FROM localized_models localized
    WHERE model.id = localized.id
    RETURNING model.id
)
SELECT
    (SELECT COUNT(*) FROM updated_fields) AS updated_field_count,
    (SELECT COUNT(*) FROM updated_relations) AS updated_relation_count,
    (SELECT COUNT(*) FROM updated_models) AS updated_model_count;
