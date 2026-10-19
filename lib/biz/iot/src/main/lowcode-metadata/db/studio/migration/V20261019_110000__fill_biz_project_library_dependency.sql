-- 上一条迁移按旧值前缀纠正 dependency，但历史库里 biz-project 的 spec 从未写入
-- dependency 键（baseline 状态），因此需要独立补齐为迁入后的目标路径。
WITH filled AS (
    UPDATE ${studioSchema}.library_definition library
    SET spec = JSONB_SET(
            library.spec,
            '{dependency}',
            TO_JSONB('//studio/lib/biz/biz-project'::TEXT),
            TRUE
        )
    FROM ${studioSchema}.lowcode_definition definition
    WHERE definition.id = library.id
      AND definition.code = 'biz-project'
      AND COALESCE(library.spec ->> 'dependency', '') <> '//studio/lib/biz/biz-project'
    RETURNING library.id
)
UPDATE ${studioSchema}.lowcode_definition definition
SET update_time = CURRENT_TIMESTAMP,
    version = definition.version + 1
FROM filled
WHERE definition.id = filled.id;
