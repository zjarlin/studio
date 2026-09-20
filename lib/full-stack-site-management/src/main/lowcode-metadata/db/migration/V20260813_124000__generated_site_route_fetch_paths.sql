UPDATE lowcode_route_binding
SET route_config = jsonb_set(
        route_config,
        '{fetchPaths}',
        CASE route_config ->> 'className'
            WHEN 'SiteBanner' THEN '["imageFile.id","imageFile.url","imageFile.name","imageFile.type"]'::jsonb
            WHEN 'SitePartner' THEN '["logoFile.id","logoFile.url","logoFile.name","logoFile.type"]'::jsonb
            WHEN 'CompanyCertificate' THEN '["imageFile.id","imageFile.url","imageFile.name","imageFile.type"]'::jsonb
            WHEN 'SiteProduct' THEN '["coverFile.id","coverFile.url","coverFile.name","coverFile.type"]'::jsonb
            WHEN 'SiteSolution' THEN '["coverFile.id","coverFile.url","coverFile.name","coverFile.type"]'::jsonb
        END
    ),
    update_time = TIMESTAMP '2026-08-13 12:40:00',
    version = version + 1
WHERE target_module = ':lib:biz:offcial'
  AND route_config ->> 'className' IN (
      'SiteBanner', 'SitePartner', 'CompanyCertificate', 'SiteProduct', 'SiteSolution'
  );
