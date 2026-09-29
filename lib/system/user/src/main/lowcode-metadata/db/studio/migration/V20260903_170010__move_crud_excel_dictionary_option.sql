UPDATE ${studioSchema}.lowcode_dto
SET fields = replace(
        fields::text,
        'site.addzero.platform.crud.CrudExcelDictionaryOption',
        'site.addzero.platform.crud.excel.model.CrudExcelDictionaryOption'
    )::jsonb,
    update_time = TIMESTAMP '2026-09-03 17:00:10'
WHERE fields::text LIKE '%site.addzero.platform.crud.CrudExcelDictionaryOption%';
