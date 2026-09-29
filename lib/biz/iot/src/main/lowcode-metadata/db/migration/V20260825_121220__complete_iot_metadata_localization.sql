WITH model_text(model_code, remark) AS (
    VALUES
        ('iotRepairTaskRecord', '实体源码由版本化低代码元数据生成。')
), parameter_text(parameter_name, description) AS (
    VALUES
        ('actionText', '操作说明'),
        ('categoryType', '分类类型'),
        ('command', '操作命令'),
        ('createTimeEnd', '创建时间终点'),
        ('createTimeStart', '创建时间起点'),
        ('depth', '查询深度'),
        ('deviceId', '设备编号'),
        ('dispatcherName', '派单人姓名'),
        ('endTime', '结束时间'),
        ('handleContent', '处理内容'),
        ('handleFileIds', '处理文件编号'),
        ('handleTime', '处理时间'),
        ('id', '编号'),
        ('ids', '编号集合'),
        ('keyword', '关键词'),
        ('maintenanceTypeText', '保养类型说明'),
        ('malfunctionId', '故障上报编号'),
        ('notification', '通知内容'),
        ('operatorName', '操作人姓名'),
        ('pageNo', '页码'),
        ('pageSize', '每页条数'),
        ('parentDeviceId', '父设备编号'),
        ('plan', '保养计划'),
        ('projectId', '项目编号'),
        ('query', '查询条件'),
        ('relation', '关系类型'),
        ('repairImages', '维修图片'),
        ('rulePlanId', '规则方案编号'),
        ('selectParentMode', '是否选择父节点'),
        ('startTime', '开始时间'),
        ('status', '状态'),
        ('task', '任务'),
        ('taskStatus', '任务状态'),
        ('type', '类型'),
        ('version', '版本号')
), target_models AS (
    SELECT model.id, model.model_code
    FROM lowcode_model model
    JOIN library_feature feature ON feature.id = model.feature_id
    JOIN library_definition library ON library.id = feature.library_id
    WHERE model.status = 1
      AND library.spec ->> 'dependency' = '//lib/biz/iot'
), target_contracts AS (
    SELECT contract.id, contract.operations
    FROM lowcode_api_contract contract
    JOIN library_feature feature ON feature.id = contract.feature_id
    JOIN library_definition library ON library.id = feature.library_id
    WHERE contract.status = 1
      AND library.spec ->> 'dependency' = '//lib/biz/iot'
), localized_contracts AS (
    SELECT contract.id,
           COALESCE((
               SELECT JSONB_AGG(
                   CASE
                       WHEN operation.value ? 'parameters' THEN JSONB_SET(
                           operation.value,
                           '{parameters}',
                           COALESCE((
                               SELECT JSONB_AGG(
                                   CASE
                                       WHEN translation.parameter_name IS NULL THEN parameter.value
                                       ELSE JSONB_SET(
                                           parameter.value,
                                           '{description}',
                                           TO_JSONB(translation.description),
                                           TRUE
                                       )
                                   END
                                   ORDER BY parameter.ordinality
                               )
                               FROM JSONB_ARRAY_ELEMENTS(operation.value -> 'parameters')
                                    WITH ORDINALITY AS parameter(value, ordinality)
                               LEFT JOIN parameter_text translation
                                 ON translation.parameter_name = parameter.value ->> 'name'
                           ), '[]'::JSONB),
                           TRUE
                       )
                       ELSE operation.value
                   END
                   ORDER BY operation.ordinality
               )
               FROM JSONB_ARRAY_ELEMENTS(contract.operations)
                    WITH ORDINALITY AS operation(value, ordinality)
           ), '[]'::JSONB) AS operations
    FROM target_contracts contract
    WHERE EXISTS (
        SELECT 1
        FROM JSONB_ARRAY_ELEMENTS(contract.operations) operation(value)
        CROSS JOIN LATERAL JSONB_ARRAY_ELEMENTS(
            COALESCE(operation.value -> 'parameters', '[]'::JSONB)
        ) parameter(value)
        JOIN parameter_text translation
          ON translation.parameter_name = parameter.value ->> 'name'
    )
), updated_models AS (
    UPDATE lowcode_model model
    SET remark = translation.remark,
        update_time = TIMESTAMP '2026-08-25 12:12:20',
        version = model.version + 1
    FROM target_models target
    JOIN model_text translation ON translation.model_code = target.model_code
    WHERE model.id = target.id
    RETURNING model.id
), updated_contracts AS (
    UPDATE lowcode_api_contract contract
    SET operations = localized.operations,
        update_time = TIMESTAMP '2026-08-25 12:12:20',
        version = contract.version + 1
    FROM localized_contracts localized
    WHERE contract.id = localized.id
    RETURNING contract.id
)
SELECT
    (SELECT COUNT(*) FROM updated_models) AS updated_model_count,
    (SELECT COUNT(*) FROM updated_contracts) AS updated_contract_count;
