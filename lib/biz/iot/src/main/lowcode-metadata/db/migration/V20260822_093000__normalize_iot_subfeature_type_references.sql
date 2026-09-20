UPDATE lowcode_model
SET entity_config = replace(
        entity_config::TEXT,
        'site.addzero.biz.iot.repair.generated.IotRepairTaskRecord',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord'
    )::JSONB,
    update_time = TIMESTAMP '2026-08-22 09:30:00'
WHERE entity_config::TEXT LIKE '%site.addzero.biz.iot.repair.generated.IotRepairTaskRecord%';

UPDATE lowcode_field
SET kotlin_type = replace(
        kotlin_type,
        'site.addzero.biz.iot.repair.generated.IotRepairTaskRecord',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord'
    ),
    update_time = TIMESTAMP '2026-08-22 09:30:00'
WHERE kotlin_type LIKE '%site.addzero.biz.iot.repair.generated.IotRepairTaskRecord%';

UPDATE lowcode_dto
SET fields = replace(
        fields::TEXT,
        'site.addzero.biz.iot.repair.generated.IotRepairTaskRecord',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord'
    )::JSONB,
    update_time = TIMESTAMP '2026-08-22 09:30:00'
WHERE fields::TEXT LIKE '%site.addzero.biz.iot.repair.generated.IotRepairTaskRecord%';

UPDATE lowcode_api_contract
SET operations = replace(
        operations::TEXT,
        'site.addzero.biz.iot.repair.generated.IotRepairTaskRecord',
        'site.addzero.biz.iot.repair.task.generated.entity.IotRepairTaskRecord'
    )::JSONB,
    update_time = TIMESTAMP '2026-08-22 09:30:00'
WHERE operations::TEXT LIKE '%site.addzero.biz.iot.repair.generated.IotRepairTaskRecord%';
