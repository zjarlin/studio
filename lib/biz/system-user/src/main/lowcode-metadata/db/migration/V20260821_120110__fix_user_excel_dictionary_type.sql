UPDATE lowcode_dto
SET fields = (
        SELECT jsonb_agg(
            CASE
                WHEN field.value ->> 'name' = 'dictionaries'
                THEN jsonb_set(
                    field.value,
                    '{kotlinType,arguments,1,arguments,0,qualifiedName}',
                    to_jsonb('site.addzero.platform.crud.CrudExcelDictionaryOption'::text)
                )
                ELSE field.value
            END
            ORDER BY field.ordinality
        )
        FROM jsonb_array_elements(lowcode_dto.fields) WITH ORDINALITY AS field(value, ordinality)
    ),
    update_time = TIMESTAMP '2026-08-21 12:01:10'
WHERE dto_code = 'systemUserExcelCatalog';
