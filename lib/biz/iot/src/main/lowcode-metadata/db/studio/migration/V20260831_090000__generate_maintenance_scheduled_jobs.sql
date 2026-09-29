INSERT INTO ${studioSchema}.convention_file (
    id,
    create_time,
    update_time,
    feature_id,
    file_code,
    name,
    class_name,
    kind,
    status,
    description
)
VALUES
    (
        -20260831090001,
        TIMESTAMP '2026-08-31 09:00:00',
        TIMESTAMP '2026-08-31 09:00:00',
        (
            SELECT feature.id
            FROM ${studioSchema}.library_feature feature
            INNER JOIN ${studioSchema}.lowcode_definition definition ON definition.id = feature.library_id
            WHERE definition.code = '${contributorId}'
              AND feature.feature_code = 'maintenance'
        ),
        'generateDueMaintenanceTasks',
        '生成到期保养任务',
        'GenerateDueMaintenanceTasksJob',
        'SCHEDULED_JOB',
        1,
        '补生成已经到期的保养任务。'
    ),
    (
        -20260831090002,
        TIMESTAMP '2026-08-31 09:00:00',
        TIMESTAMP '2026-08-31 09:00:00',
        (
            SELECT feature.id
            FROM ${studioSchema}.library_feature feature
            INNER JOIN ${studioSchema}.lowcode_definition definition ON definition.id = feature.library_id
            WHERE definition.code = '${contributorId}'
              AND feature.feature_code = 'maintenance'
        ),
        'markOverdueMaintenanceTasks',
        '标记逾期保养任务',
        'MarkOverdueMaintenanceTasksJob',
        'SCHEDULED_JOB',
        1,
        '把超过截止时间的保养任务标记为逾期。'
    );
