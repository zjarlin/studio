INSERT INTO ${studioSchema}.library_feature (
    id,
    create_time,
    update_time,
    library_id,
    feature_code,
    name,
    description
)
VALUES (
    -20260830090001,
    TIMESTAMP '2026-08-30 09:00:00',
    TIMESTAMP '2026-08-30 09:00:00',
    (
        SELECT library.id
        FROM ${studioSchema}.library_definition library
        INNER JOIN ${studioSchema}.lowcode_definition definition ON definition.id = library.id
        WHERE definition.code = '${contributorId}'
    ),
    'test',
    '测试',
    '验证手写端点和约定文件生成链路。'
);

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
VALUES (
    -20260830090002,
    TIMESTAMP '2026-08-30 09:00:00',
    TIMESTAMP '2026-08-30 09:00:00',
    (
        SELECT feature.id
        FROM ${studioSchema}.library_feature feature
        INNER JOIN ${studioSchema}.lowcode_definition definition ON definition.id = feature.library_id
        WHERE definition.code = '${contributorId}'
          AND feature.feature_code = 'test'
    ),
    'test',
    '测试定时任务',
    'TestJob',
    'SCHEDULED_JOB',
    1,
    '用于验证定时任务约定文件的首次物化。'
);
