-- 收尾（SQLite）：同 PostgreSQL 的 V20261111_190000__drop_iot_project.sql。
-- 触发器已在 V20261111_180000 里摘除，这里直接销毁空表与残余节点。
DROP TABLE IF EXISTS iot_project_do_user_mapping;
DROP TABLE IF EXISTS iot_project;
DELETE FROM iot_node WHERE source_type = 'iot_project' OR kind = 'PROJECT';

-- 「项目」不再是图上的节点类型，字典项一并下线。
DELETE FROM system_dict_data WHERE dict_type = 'node_type' AND value = 'PROJECT';
