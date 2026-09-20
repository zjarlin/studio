-- Remove route bindings whose handwritten entities were removed by the media consolidation.
DELETE FROM lowcode_route_binding
WHERE route_code IN (
    'site.addzero.biz.site.attachment.SiteAttachment',
    'site.addzero.biz.site.recruitment.JobApplication'
);

-- Admin update contracts accept file identifiers while public/admin responses keep exposing URLs.
UPDATE lowcode_api_contract contract
SET operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'operationCode' = 'updateCompany' THEN
                    jsonb_set(
                        operation #- '{requestBody,schema,properties,coverUrl}',
                        '{requestBody,schema,properties,coverFileId}',
                        '{"type":"integer","format":"int64"}'::jsonb,
                        TRUE
                    )
                ELSE operation
            END
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-13 09:30:00'
WHERE contract_code = 'companyProfile';

UPDATE lowcode_api_contract contract
SET operations = (
        SELECT jsonb_agg(
            CASE
                WHEN operation ->> 'operationCode' = 'updateConfig' THEN
                    jsonb_set(
                        operation #- '{requestBody,schema,properties,wechatQrUrl}',
                        '{requestBody,schema,properties,wechatQrFileId}',
                        '{"type":"integer","format":"int64"}'::jsonb,
                        TRUE
                    )
                ELSE operation
            END
            ORDER BY ordinal
        )
        FROM jsonb_array_elements(contract.operations) WITH ORDINALITY AS item(operation, ordinal)
    ),
    version = version + 1,
    update_time = TIMESTAMP '2026-08-13 09:30:00'
WHERE contract_code = 'siteConfig';

-- SiteNews is metadata-owned: replace the obsolete scalar URL with a typed StoredFile relation.
DELETE FROM lowcode_field
WHERE model_id = (SELECT id FROM lowcode_model WHERE model_code = 'siteNews')
  AND field_code = 'coverUrl';

INSERT INTO lowcode_relation (
    id, create_time, update_time, model_id, order_no, relation_code, label, relation_type,
    target_model_id, join_column, mapped_by, join_table, join_table_join_column,
    join_table_inverse_column, required, list_visible, form_visible
)
SELECT
    -2026081309301,
    TIMESTAMP '2026-08-13 09:30:00',
    TIMESTAMP '2026-08-13 09:30:00',
    source.id,
    4,
    'coverFile',
    '封面文件',
    'MANY_TO_ONE',
    target.id,
    'cover_file_id',
    NULL,
    NULL,
    NULL,
    NULL,
    FALSE,
    TRUE,
    TRUE
FROM lowcode_model source
CROSS JOIN lowcode_model target
WHERE source.model_code = 'siteNews'
  AND target.model_code = 'storedFile'
ON CONFLICT (model_id, relation_code) DO UPDATE SET
    update_time = EXCLUDED.update_time,
    order_no = EXCLUDED.order_no,
    label = EXCLUDED.label,
    relation_type = EXCLUDED.relation_type,
    target_model_id = EXCLUDED.target_model_id,
    join_column = EXCLUDED.join_column,
    mapped_by = EXCLUDED.mapped_by,
    join_table = EXCLUDED.join_table,
    join_table_join_column = EXCLUDED.join_table_join_column,
    join_table_inverse_column = EXCLUDED.join_table_inverse_column,
    required = EXCLUDED.required,
    list_visible = EXCLUDED.list_visible,
    form_visible = EXCLUDED.form_visible;

UPDATE lowcode_model
SET dto_definitions = $json$[
  {
    "dtoCode": "newsListView",
    "className": "NewsListView",
    "kind": "VIEW",
    "fields": [
      {"name":"id","sourcePath":"id","nullability":"INHERIT"},
      {"name":"title","sourcePath":"title","nullability":"INHERIT"},
      {"name":"category","sourcePath":"category","nullability":"INHERIT"},
      {"name":"summary","sourcePath":"summary","nullability":"INHERIT"},
      {"name":"coverUrl","sourcePath":"coverFile.url","nullability":"INHERIT"},
      {"name":"author","sourcePath":"author","nullability":"INHERIT"},
      {"name":"publishedAt","sourcePath":"publishedAt","nullability":"INHERIT"},
      {"name":"status","sourcePath":"status","nullability":"INHERIT"},
      {"name":"sortOrder","sourcePath":"sortOrder","nullability":"INHERIT"},
      {"name":"enabled","sourcePath":"enabled","nullability":"INHERIT"}
    ]
  },
  {
    "dtoCode": "newsDetailView",
    "className": "NewsDetailView",
    "kind": "VIEW",
    "fields": [
      {"name":"id","sourcePath":"id","nullability":"INHERIT"},
      {"name":"title","sourcePath":"title","nullability":"INHERIT"},
      {"name":"category","sourcePath":"category","nullability":"INHERIT"},
      {"name":"summary","sourcePath":"summary","nullability":"INHERIT"},
      {"name":"coverUrl","sourcePath":"coverFile.url","nullability":"INHERIT"},
      {"name":"author","sourcePath":"author","nullability":"INHERIT"},
      {"name":"publishedAt","sourcePath":"publishedAt","nullability":"INHERIT"},
      {"name":"contentHtml","sourcePath":"contentHtml","nullability":"INHERIT"},
      {"name":"status","sourcePath":"status","nullability":"INHERIT"},
      {"name":"sortOrder","sourcePath":"sortOrder","nullability":"INHERIT"},
      {"name":"enabled","sourcePath":"enabled","nullability":"INHERIT"},
      {"name":"createdAt","sourcePath":"createdAt","nullability":"INHERIT"},
      {"name":"updatedAt","sourcePath":"updatedAt","nullability":"INHERIT"}
    ]
  },
  {
    "dtoCode": "newsRequest",
    "className": "NewsRequest",
    "kind": "INPUT",
    "fields": [
      {"name":"title","sourcePath":"title","nullability":"INHERIT"},
      {"name":"category","sourcePath":"category","nullability":"INHERIT"},
      {"name":"summary","sourcePath":"summary","nullability":"INHERIT"},
      {"name":"coverFileId","sourcePath":"coverFileId","nullability":"INHERIT"},
      {"name":"author","sourcePath":"author","nullability":"INHERIT"},
      {"name":"publishedAt","sourcePath":"publishedAt","nullability":"INHERIT"},
      {"name":"contentHtml","sourcePath":"contentHtml","nullability":"INHERIT"},
      {"name":"status","sourcePath":"status","nullability":"NULLABLE"},
      {"name":"sortOrder","sourcePath":"sortOrder","nullability":"NULLABLE"},
      {"name":"enabled","sourcePath":"enabled","nullability":"NULLABLE"}
    ]
  }
]$json$::jsonb,
    version = version + 1,
    update_time = TIMESTAMP '2026-08-13 09:30:00'
WHERE model_code = 'siteNews';
