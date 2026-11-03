WITH dto_data(id, dto_code, name, class_name, visibility, fields, description) AS (
    VALUES
      (-202608210086001, 'iotDashboardStatsOutput', 'IoT 仪表盘统计输出', 'IotDashboardStatsOutput', 'PUBLIC',
       $json$[
         {"name":"product","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotProductStatsOutput","arguments":[],"nullable":false}},
         {"name":"device","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotDeviceStatsOutput","arguments":[],"nullable":false}},
         {"name":"online","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotOnlineStatsOutput","arguments":[],"nullable":false}},
         {"name":"message","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotDeviceMessageStatsOutput","arguments":[],"nullable":false}},
         {"name":"messageTrend","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotStatsTimePointOutput","arguments":[],"nullable":false}],"nullable":false}},
         {"name":"deviceDistribution","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotDeviceDistributionPointOutput","arguments":[],"nullable":false}],"nullable":false}}
       ]$json$::jsonb, 'IoT 仪表盘完整统计输出。'),
      (-202608210086002, 'iotStatsOverviewOutput', 'IoT 统计总览输出', 'IotStatsOverviewOutput', 'PUBLIC',
       $json$[
         {"name":"product","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotProductStatsOutput","arguments":[],"nullable":false}},
         {"name":"device","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotDeviceStatsOutput","arguments":[],"nullable":false}},
         {"name":"online","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotOnlineStatsOutput","arguments":[],"nullable":false}},
         {"name":"message","nullability":"NON_NULL","kotlinType":{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotDeviceMessageStatsOutput","arguments":[],"nullable":false}}
       ]$json$::jsonb, 'IoT 仪表盘顶部统计输出。'),
      (-202608210086003, 'iotProductStatsOutput', 'IoT 产品统计输出', 'IotProductStatsOutput', 'PUBLIC',
       $json$[{"name":"totalCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"normalCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"disabledCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}}]$json$::jsonb,
       'IoT 产品数量统计输出。'),
      (-202608210086004, 'iotDeviceStatsOutput', 'IoT 设备统计输出', 'IotDeviceStatsOutput', 'PUBLIC',
       $json$[{"name":"totalCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"onlineCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"offlineCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"abnormalCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"unknownCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}}]$json$::jsonb,
       'IoT 设备数量统计输出。'),
      (-202608210086005, 'iotOnlineStatsOutput', 'IoT 在线统计输出', 'IotOnlineStatsOutput', 'PUBLIC',
       $json$[{"name":"currentOnlineCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"yesterdayOnlineCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}}]$json$::jsonb,
       'IoT 当前和昨日在线统计输出。'),
      (-202608210086006, 'iotDeviceMessageStatsOutput', 'IoT 消息统计输出', 'IotDeviceMessageStatsOutput', 'PUBLIC',
       $json$[{"name":"todayCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"monthCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}}]$json$::jsonb,
       'IoT 设备消息量统计输出。'),
      (-202608210086007, 'iotStatsTimePointOutput', 'IoT 趋势点输出', 'IotStatsTimePointOutput', 'PUBLIC',
       $json$[{"name":"timestamp","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"count","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}}]$json$::jsonb,
       'IoT 消息趋势时间点输出。'),
      (-202608210086008, 'iotDeviceDistributionPointOutput', 'IoT 设备分布点输出', 'IotDeviceDistributionPointOutput', 'PUBLIC',
       $json$[
         {"name":"id","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
         {"name":"name","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"deviceKey","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"productId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
         {"name":"productName","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
         {"name":"categoryIds","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}},
         {"name":"categoryNames","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
         {"name":"longitude","nullability":"NON_NULL","kotlinType":{"qualifiedName":"java.math.BigDecimal","arguments":[],"nullable":false}},
         {"name":"latitude","nullability":"NON_NULL","kotlinType":{"qualifiedName":"java.math.BigDecimal","arguments":[],"nullable":false}},
         {"name":"address","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}}
       ]$json$::jsonb, 'IoT 地图设备分布点输出。'),
      (-202608210086009, 'iotStatsTimeRange', 'IoT 统计时间范围', 'IotStatsTimeRange', 'INTERNAL',
       $json$[{"name":"start","nullability":"NON_NULL","kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":false}},{"name":"end","nullability":"NON_NULL","kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":false}}]$json$::jsonb,
       '统计查询的内部时间范围。'),
      (-202608210086010, 'iotDeviceMessageTrendRow', 'IoT 消息趋势行', 'IotDeviceMessageTrendRow', 'INTERNAL',
       $json$[{"name":"time","nullability":"NON_NULL","kotlinType":{"qualifiedName":"java.time.LocalDateTime","arguments":[],"nullable":false}},{"name":"count","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}}]$json$::jsonb,
       '数据库消息趋势查询的内部行。'),
      (-202608210086011, 'iotDeviceStatusCounts', 'IoT 设备状态计数', 'IotDeviceStatusCounts', 'INTERNAL',
       $json$[{"name":"totalCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"onlineCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"offlineCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"heartbeatLostCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"dataAbnormalCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},{"name":"unknownCount","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}}]$json$::jsonb,
       '设备状态聚合查询的内部计数。')
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, annotations, super_types, target_module,
    status, version, description, create_time, update_time
)
SELECT dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.iot.stats', dto_data.class_name,
       'STRUCTURE', dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
       '[]'::jsonb, '[]'::jsonb, ':lib:biz:iot', 1, 1, dto_data.description,
       TIMESTAMP '2026-08-21 03:50:00', TIMESTAMP '2026-08-21 03:50:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind, visibility = EXCLUDED.visibility, source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode, excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields, annotations = EXCLUDED.annotations, super_types = EXCLUDED.super_types,
    target_module = EXCLUDED.target_module, status = EXCLUDED.status, version = EXCLUDED.version,
    description = EXCLUDED.description, update_time = EXCLUDED.update_time;

WITH contract_data(id, contract_code, name, package_name, class_name, path, description, operations) AS (
    VALUES
      (-202608210086101, 'iotStatsApplication', 'IoT 仪表盘统计服务', 'site.addzero.biz.iot.stats', 'IotStatsService', '/iot/stats-domain', 'IoT 产品、设备、消息和分布统计。',
       $json$[
         {"operationCode":"dashboard","name":"查询仪表盘统计","path":"/iot/stats-domain/dashboard","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"startTime","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"endTime","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"iotDashboardStatsOutput"}}}},
         {"operationCode":"overview","name":"查询统计总览","path":"/iot/stats-domain/overview","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"iotStatsOverviewOutput"}}}},
         {"operationCode":"messageTrend","name":"查询消息趋势","path":"/iot/stats-domain/message-trend","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"startTime","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"endTime","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotStatsTimePointOutput","arguments":[],"nullable":false}],"nullable":false}}}},
         {"operationCode":"deviceDistribution","name":"查询设备分布","path":"/iot/stats-domain/device-distribution","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"context","location":"QUERY","required":true,"schema":{"kotlinType":{"qualifiedName":"site.addzero.platform.core.CallContext","arguments":[],"nullable":false}}}],"responseBody":{"required":true,"schema":{"kotlinType":{"qualifiedName":"kotlin.collections.List","arguments":[{"qualifiedName":"site.addzero.biz.iot.stats.generated.dto.IotDeviceDistributionPointOutput","arguments":[],"nullable":false}],"nullable":false}}}}
       ]$json$::jsonb)
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT contract_data.id, contract_data.contract_code, contract_data.name, contract_data.package_name,
       contract_data.class_name, contract_data.path, ':lib:biz:iot', 1, 1,
       contract_data.description, contract_data.operations,
       TIMESTAMP '2026-08-21 03:50:00', TIMESTAMP '2026-08-21 03:50:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name, package_name = EXCLUDED.package_name, class_name = EXCLUDED.class_name,
    path = EXCLUDED.path, target_module = EXCLUDED.target_module, status = EXCLUDED.status,
    version = EXCLUDED.version, description = EXCLUDED.description,
    operations = EXCLUDED.operations, update_time = EXCLUDED.update_time;

WITH updated AS (
    SELECT application.application_id,
        jsonb_agg(
            CASE WHEN feature.value ->> 'packageName' = 'site.addzero.biz.iot.stats'
                      AND feature.value ->> 'targetModule' = ':lib:biz:iot'
                 THEN feature.value || jsonb_build_object(
                    'dtoCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                        UNION SELECT unnest(ARRAY['iotDashboardStatsOutput', 'iotStatsOverviewOutput', 'iotProductStatsOutput', 'iotDeviceStatsOutput', 'iotOnlineStatsOutput', 'iotDeviceMessageStatsOutput', 'iotStatsTimePointOutput', 'iotDeviceDistributionPointOutput', 'iotStatsTimeRange', 'iotDeviceMessageTrendRow', 'iotDeviceStatusCounts'])
                    ) codes), '[]'::jsonb),
                    'contractCodes', COALESCE((SELECT jsonb_agg(code ORDER BY code) FROM (
                        SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                        UNION SELECT 'iotStatsApplication'
                    ) codes), '[]'::jsonb)
                 ) ELSE feature.value END
            ORDER BY feature.ordinality
        ) AS features
    FROM application_definition application
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(application.definition -> 'features', '[]'::jsonb))
        WITH ORDINALITY AS feature(value, ordinality)
    GROUP BY application.application_id
)
UPDATE application_definition application
SET definition = jsonb_set(application.definition, '{features}', updated.features, true),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-21 03:50:00'
FROM updated
WHERE updated.application_id = application.application_id;
