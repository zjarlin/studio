-- 设备模拟器退出平台：模拟能力统一由独立部署的 ProtoForge 承担。
-- 产品/设备详情移除「设备模拟器」页签，独立模拟器模型与特性一并删除。
DELETE FROM lowcode_relation
WHERE target_model_id IN (SELECT id FROM lowcode_model WHERE model_code = 'iotSimulator');

UPDATE lowcode_model model
SET route_config = jsonb_set(route_config, '{detailWorkspace,tabs}', COALESCE((
        SELECT jsonb_agg(tab ORDER BY position)
        FROM jsonb_array_elements(route_config -> 'detailWorkspace' -> 'tabs') WITH ORDINALITY AS items(tab, position)
        WHERE tab ->> 'tabCode' <> 'simulation'
    ), '[]'::jsonb)),
    version = version + 1
WHERE model_code IN ('iotDevice', 'iotProduct');

DELETE FROM lowcode_model WHERE model_code = 'iotSimulator';

DELETE FROM library_feature WHERE id = -202609161100001;
