-- 删除已经由模型编码接管的旧路由绑定，避免生成重复运行时契约。
DELETE FROM lowcode_route_binding
WHERE contributor_id = '${contributorId}'
  AND route_code IN (
      'site.addzero.biz.site.information.generated.SiteIndustryInformation',
      'site.addzero.biz.site.news.generated.SiteNews'
  );
