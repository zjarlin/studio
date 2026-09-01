INSERT INTO ${studioSchema}.lowcode_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_definition, $code_studio_baseline$
[
    {
        "id": -202608211700002,
        "code": "${contributorId}",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 2,
        "create_time": "2026-08-21T17:00:00",
        "update_time": "2026-08-21T18:15:00",
        "display_name": "审计模型",
        "definition_type": "LIBRARY"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_definition
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_definition, $code_studio_baseline$
[
    {
        "id": -202608211700002,
        "spec": {
            "kind": "BUILT_IN",
            "dataScope": {
            },
            "description": "跨领域实体共享的审计和目录模型。",
            "scanPackage": "site.addzero",
            "contributorId": "${contributorId}",
            "packagePrefix": "site.addzero",
            "schemaVersion": 3,
            "runtimeDependencies": [
            ],
            "applicationSelectable": false,
            "supportedIdentityModes": [
                "EXTERNAL_JWT",
                "LOCAL"
            ]
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.library_feature
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.library_feature, $code_studio_baseline$
[
    {
        "id": -202608221200059,
        "name": "审计模型",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200058,
        "library_id": -202608211700002,
        "create_time": "2026-08-22T12:00:00",
        "description": "跨业务实体复用的创建人和更新人关联。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "platform.persistence.model"
    },
    {
        "id": -202608221200058,
        "name": "persistence",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200057,
        "library_id": -202608211700002,
        "create_time": "2026-08-22T12:00:00",
        "description": null,
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "platform.persistence"
    },
    {
        "id": -202608221200057,
        "name": "platform",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700002,
        "create_time": "2026-08-22T12:00:00",
        "description": null,
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "platform"
    },
    {
        "id": -202608221200056,
        "name": "用户共享模型",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200054,
        "library_id": -202608211700002,
        "create_time": "2026-08-22T12:00:00",
        "description": "审计关联依赖的用户、部门、角色和菜单实体。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "biz.system.user"
    },
    {
        "id": -202608221200055,
        "name": "区域共享模型",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200054,
        "library_id": -202608211700002,
        "create_time": "2026-08-22T12:00:00",
        "description": "为避免审计依赖环而集中生成的区域实体。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "biz.system.area"
    },
    {
        "id": -202608221200054,
        "name": "基础共享模型",
        "creator": null,
        "updater": null,
        "parent_id": -202608221200053,
        "library_id": -202608211700002,
        "create_time": "2026-08-22T12:00:00",
        "description": "为避免审计依赖环而集中生成的基础实体。",
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "biz.system"
    },
    {
        "id": -202608221200053,
        "name": "biz",
        "creator": null,
        "updater": null,
        "parent_id": null,
        "library_id": -202608211700002,
        "create_time": "2026-08-22T12:00:00",
        "description": null,
        "update_time": "2026-08-22T12:00:00",
        "feature_code": "biz"
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_model
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_model, $code_studio_baseline$
[
    {
        "id": -202608210040001,
        "name": "用户审计关联",
        "remark": "绑定系统用户的创建人与更新人能力，由模型元数据生成。",
        "status": 1,
        "creator": null,
        "updater": null,
        "version": 1,
        "class_name": "BaseAudit",
        "feature_id": -202608221200059,
        "model_code": "baseAudit",
        "model_type": "MAPPED_SUPERCLASS",
        "table_name": "base_audit",
        "create_time": "2026-08-21T00:40:00",
        "update_time": "2026-08-21T00:40:00",
        "route_config": null,
        "entity_config": {
            "baseMode": "INHERITED",
            "sourceMode": "GENERATED",
            "superTypes": [
            ],
            "inheritedProperties": [
            ]
        }
    }
]
$code_studio_baseline$::jsonb);

INSERT INTO ${studioSchema}.lowcode_relation
SELECT * FROM jsonb_populate_recordset(NULL::${studioSchema}.lowcode_relation, $code_studio_baseline$
[
    {
        "id": -202608210040101,
        "label": "更新人",
        "creator": null,
        "updater": null,
        "model_id": -202608210040001,
        "order_no": 1,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T00:40:00",
        "join_column": "updater",
        "update_time": "2026-08-21T00:40:00",
        "form_visible": false,
        "list_visible": false,
        "relation_code": "updater",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5048,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    },
    {
        "id": -202608210040102,
        "label": "创建人",
        "creator": null,
        "updater": null,
        "model_id": -202608210040001,
        "order_no": 2,
        "required": false,
        "mapped_by": null,
        "join_table": null,
        "create_time": "2026-08-21T00:40:00",
        "join_column": "creator",
        "update_time": "2026-08-21T00:40:00",
        "form_visible": false,
        "list_visible": false,
        "relation_code": "creator",
        "relation_type": "MANY_TO_ONE",
        "create_writable": true,
        "target_model_id": -5048,
        "update_writable": true,
        "dissociate_action": "NONE",
        "join_table_join_column": null,
        "join_table_filter_column": null,
        "join_table_filter_values": null,
        "join_table_inverse_column": null
    }
]
$code_studio_baseline$::jsonb);
