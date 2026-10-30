WITH dto_text(dto_code, name) AS (
    VALUES
      ('informationDetailView', '资讯详情视图'),
      ('informationFeaturedView', '精选资讯视图'),
      ('informationListView', '资讯列表视图'),
      ('informationRequest', '资讯请求'),
      ('newsDetailView', '新闻详情视图'),
      ('newsListView', '新闻列表视图')
)
UPDATE lowcode_dto dto
SET name = dto_text.name,
    update_time = TIMESTAMP '2026-08-25 12:12:00',
    version = dto.version + 1
FROM dto_text
WHERE dto.dto_code = dto_text.dto_code
  AND dto.name IS DISTINCT FROM dto_text.name;
