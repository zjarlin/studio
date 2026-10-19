-- 仓库收敛构建顶点：IoT 与项目业务模块从父仓 lib/ 迁入 studio 子模块
-- （//lib/biz/* → //studio/lib/biz/*）。library.spec.dependency 持久化的是内部模块
-- 路径，生成应用时按它解析 targetModule，因此已入库的旧值必须一并纠正。
-- 只加不改：旧迁移文本保持不变，这里对已应用的数据做更正。
-- 仅限本次迁移的库（iot、biz-project）；其它库（如 offcial）仍指向各自既有路径。
WITH renamed AS (
    UPDATE ${studioSchema}.library_definition library
    SET spec = JSONB_SET(
            library.spec,
            '{dependency}',
            TO_JSONB(
                REPLACE(
                    REPLACE(library.spec ->> 'dependency', '//backend/biz/', '//studio/lib/biz/'),
                    '//lib/biz/',
                    '//studio/lib/biz/'
                )::TEXT
            ),
            TRUE
        )
    FROM ${studioSchema}.lowcode_definition definition
    WHERE definition.id = library.id
      AND definition.code IN ('iot', 'biz-project')
      AND (
          library.spec ->> 'dependency' LIKE '//lib/biz/%'
          OR library.spec ->> 'dependency' LIKE '//backend/biz/%'
      )
    RETURNING library.id
)
UPDATE ${studioSchema}.lowcode_definition definition
SET update_time = CURRENT_TIMESTAMP,
    version = definition.version + 1
FROM renamed
WHERE definition.id = renamed.id;
