UPDATE lowcode_route_binding
SET route_config = jsonb_set(
    route_config,
    '{properties}',
    '[{"name":"recruitmentRequirements","type":"array","format":null,"required":true,"arrayItemType":"object","description":"结构化的招聘说明，可按宿主需要组织多组内容。"}]'::JSONB
)
WHERE route_code = 'site.addzero.biz.site.recruitment.SiteJob';
