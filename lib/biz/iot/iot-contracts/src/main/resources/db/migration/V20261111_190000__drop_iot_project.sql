-- 收尾：业务「项目」维度退役后，`iot_project` 与 `iot_project_do_user_mapping`
-- 已无任何读写方（模块 lib/biz/biz-project 已删除）。前一步
-- V20261111_180000__retire_project_dimension.sql 只是把引用它的列/外键/视图摘掉，
-- 这里把空表也一并销毁，避免留下「项目」这个概念的任何残余。
--
-- 幂等：表可能因历史环境差异不存在，全部 IF EXISTS。
DROP TABLE IF EXISTS iot_project_do_user_mapping;
DROP TABLE IF EXISTS iot_project;

-- 图节点里可能残留的历史项目节点（source_type='iot_project'）一并清掉。
DELETE FROM iot_node WHERE source_type = 'iot_project' OR kind = 'PROJECT';

-- 「项目」不再是图上的节点类型，字典项一并下线（V20260826_091600 曾把它种进 node_type）。
DELETE FROM system_dict_data WHERE dict_type = 'node_type' AND value = 'PROJECT';

-- 低代码运行时契约快照里还留着 biz-project 模块那一份（它的 R__ 迁移已随模块删除），
-- 不清掉的话运行时仍会看到一个已不存在的模块契约。
DO $cleanup$
BEGIN
    IF to_regclass('lowcode_runtime_contract') IS NOT NULL THEN
        DELETE FROM lowcode_runtime_contract WHERE target_module = ':lib:biz:biz-project';
    END IF;
END;
$cleanup$;
