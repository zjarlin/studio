UPDATE lowcode_dto
SET name = '新闻输入',
    version = version + 1,
    update_time = TIMESTAMP '2026-08-20 18:11:00'
WHERE dto_code = 'newsRequest';
