-- 契约与功能实现分模块后，功能模块的生成 ServiceImpl 需要访问这些跨模块 DTO。
UPDATE lowcode_dto
SET visibility = 'PUBLIC',
    update_time = TIMESTAMP '2026-11-03 21:10:00',
    version = version + 1
WHERE dto_code IN (
    'iotDeviceExcelCatalog',
    'deviceTopologyTreeGraph',
    'iotDeviceImportProduct',
    'iotStatsTimeRange',
    'iotDeviceStatusCounts',
    'iotDeviceMessageTrendRow'
);
