INSERT INTO system_menu (
    id, create_time, update_time, name, permission, type, sort, parent_id,
    path, icon, component, component_name, status, visible, keep_alive, always_show
)
SELECT 3000000000000006150, now(), now(), '设备采集', '', 2, 8,
    COALESCE((SELECT parent_id FROM system_menu WHERE component = 'generated/IotDevice/index' ORDER BY id LIMIT 1), 0),
    'collection', 'ep:connection', 'iot/collection/index', 'DeviceCollection', 1, TRUE, FALSE, TRUE
WHERE NOT EXISTS (SELECT 1 FROM system_menu WHERE component = 'iot/collection/index');

INSERT INTO role_menu_mapping (role_id, menu_id)
SELECT r.id, m.id FROM system_role r CROSS JOIN system_menu m
WHERE r.code = 'super_admin' AND m.component = 'iot/collection/index'
ON CONFLICT DO NOTHING;
