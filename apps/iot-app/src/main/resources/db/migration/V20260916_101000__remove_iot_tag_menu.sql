-- 清除标签入口及其动作授权，保留其他菜单身份和授权。
DELETE FROM role_menu_mapping
WHERE menu_id IN (
    SELECT id FROM system_menu
    WHERE component = 'generated/IotTag/index'
       OR path IN ('iot/tag', '/iot/tag')
       OR permission LIKE 'iot:tag:%'
);

DELETE FROM system_menu
WHERE component = 'generated/IotTag/index'
   OR path IN ('iot/tag', '/iot/tag')
   OR permission LIKE 'iot:tag:%';
