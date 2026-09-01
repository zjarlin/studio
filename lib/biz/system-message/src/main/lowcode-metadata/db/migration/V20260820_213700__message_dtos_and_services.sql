WITH dto_data(id, dto_code, name, class_name, kind, visibility, fields, description) AS (
    VALUES
      (
        -202608202137001, 'notifyTemplateSendInput', '模板通知发送输入', 'NotifyTemplateSendInput',
        'INPUT', 'PUBLIC',
        $json$[
          {"name":"userId","sourcePath":"userId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"接收用户编号。"}},
          {"name":"templateCode","sourcePath":"templateCode","nullability":"NULLABLE","schema":{"type":"string","description":"消息模板编码。"}},
          {"name":"templateParams","sourcePath":"templateParams","nullability":"NON_NULL","schema":{"type":"object","description":"模板参数。"},"defaultValue":{"kind":"EMPTY_MAP"}}
        ]$json$::jsonb,
        '按模板发送站内通知的输入。'
      ),
      (
        -202608202137002, 'userMessagePageInput', '用户消息分页输入', 'UserMessagePageInput',
        'INPUT', 'PUBLIC',
        $json$[
          {"name":"userId","sourcePath":"userId","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"当前用户编号。"}},
          {"name":"tenantId","sourcePath":"tenantId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"访问租户编号。"}},
          {"name":"types","sourcePath":"types","nullability":"NULLABLE","schema":{"type":"array","items":{"type":"string"},"description":"消息类型筛选。"}},
          {"name":"keyword","sourcePath":"keyword","nullability":"NULLABLE","schema":{"type":"string","description":"消息关键字。"}},
          {"name":"readStatus","sourcePath":"readStatus","nullability":"NULLABLE","schema":{"type":"boolean","description":"已读状态。"}},
          {"name":"createTimeStart","sourcePath":"createTimeStart","nullability":"NULLABLE","schema":{"type":"string","format":"date-time","description":"创建时间起点。"}},
          {"name":"createTimeEnd","sourcePath":"createTimeEnd","nullability":"NULLABLE","schema":{"type":"string","format":"date-time","description":"创建时间终点。"}},
          {"name":"pageNo","sourcePath":"pageNo","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"页码。"}},
          {"name":"pageSize","sourcePath":"pageSize","nullability":"NON_NULL","schema":{"type":"integer","format":"int32","description":"每页条数；-1 表示全部。"}}
        ]$json$::jsonb,
        '解析用户消息查询参数后的分页输入。'
      ),
      (
        -202608202137003, 'userMessageOutput', '用户消息输出', 'UserMessageOutput',
        'OUTPUT', 'PUBLIC',
        $json$[
          {"name":"id","sourcePath":"id","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"消息编号。"}},
          {"name":"createTime","sourcePath":"createTime","nullability":"NON_NULL","schema":{"type":"string","format":"date-time","description":"创建时间。"}},
          {"name":"updateTime","sourcePath":"updateTime","nullability":"NULLABLE","schema":{"type":"string","format":"date-time","description":"更新时间。"}},
          {"name":"updater","sourcePath":"updater","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"更新用户编号。"}},
          {"name":"creator","sourcePath":"creator","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"创建用户编号。"}},
          {"name":"tenantId","sourcePath":"tenantId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"租户编号。"}},
          {"name":"user","sourcePath":"user","nullability":"NULLABLE","schema":{"typeRef":{"modelCode":"systemUser","dtoCode":""},"description":"接收用户。"}},
          {"name":"type","sourcePath":"type","nullability":"NON_NULL","schema":{"type":"string","description":"消息类型。"},"annotations":[{"qualifiedName":"site.addzero.dictionary.translation.Dict","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"system_user_message_type"}]}]},
          {"name":"sourceId","sourcePath":"sourceId","nullability":"NULLABLE","schema":{"type":"integer","format":"int64","description":"来源编号。"}},
          {"name":"urgentStatus","sourcePath":"urgentStatus","nullability":"NULLABLE","schema":{"type":"string","description":"紧急程度。"},"annotations":[{"qualifiedName":"site.addzero.dictionary.translation.Dict","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"system_notice_level"}]}]},
          {"name":"title","sourcePath":"title","nullability":"NULLABLE","schema":{"type":"string","description":"消息标题。"}},
          {"name":"content","sourcePath":"content","nullability":"NULLABLE","schema":{"type":"string","description":"消息内容。"}},
          {"name":"params","sourcePath":"params","nullability":"NULLABLE","schema":{"type":"object","description":"消息参数。"}},
          {"name":"readTime","sourcePath":"readTime","nullability":"NULLABLE","schema":{"type":"string","format":"date-time","description":"读取时间。"}},
          {"name":"publisherDeptNames","sourcePath":"publisherDeptNames","nullability":"NON_NULL","schema":{"type":"array","items":{"type":"string"},"description":"发布部门名称。"}},
          {"name":"recipientDeptNames","sourcePath":"recipientDeptNames","nullability":"NON_NULL","schema":{"type":"array","items":{"type":"string"},"description":"接收部门名称。"}},
          {"name":"readStatus","sourcePath":"readStatus","nullability":"NON_NULL","schema":{"type":"boolean","description":"已读状态。"},"annotations":[{"qualifiedName":"site.addzero.dictionary.translation.Dict","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"system_user_message_read_status"}]}]}
        ]$json$::jsonb,
        '用户站内消息响应。'
      ),
      (
        -202608202137004, 'userMessagePageOutput', '用户消息分页输出', 'UserMessagePageOutput',
        'OUTPUT', 'PUBLIC',
        $json$[
          {"name":"list","sourcePath":"list","nullability":"NON_NULL","schema":{"type":"array","items":{"typeRef":{"dtoCode":"userMessageOutput"}},"description":"消息列表。"}},
          {"name":"total","sourcePath":"total","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"总条数。"},"annotations":[{"qualifiedName":"tools.jackson.databind.annotation.JsonSerialize","useSiteTarget":"GET","arguments":[{"name":"using","kind":"CLASS","value":"tools.jackson.databind.ser.std.ToStringSerializer"}]}]}
        ]$json$::jsonb,
        '用户消息分页响应。'
      ),
      (
        -202608202137005, 'messageTabOutput', '消息页签输出', 'MessageTabOutput',
        'OUTPUT', 'PUBLIC',
        $json$[
          {"name":"type","sourcePath":"type","nullability":"NON_NULL","schema":{"type":"string","description":"消息类型。"},"annotations":[{"qualifiedName":"site.addzero.dictionary.translation.Dict","useSiteTarget":"GET","arguments":[{"kind":"STRING","value":"system_user_message_type"}]}]},
          {"name":"unreadCount","sourcePath":"unreadCount","nullability":"NON_NULL","schema":{"type":"integer","format":"int64","description":"未读数量。"}}
        ]$json$::jsonb,
        '用户消息类型页签。'
      ),
      (
        -202608202137006, 'notifyMessagePublish', '模板通知发布参数', 'NotifyMessagePublishInput',
        'STRUCTURE', 'PUBLIC',
        $json$[
          {"name":"userId","sourcePath":"userId","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}},
          {"name":"templateCode","sourcePath":"templateCode","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}},
          {"name":"sourceId","sourcePath":"sourceId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
          {"name":"title","sourcePath":"title","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.String","arguments":[],"nullable":true}},
          {"name":"templateParams","sourcePath":"templateParams","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.Any","arguments":[],"nullable":true}],"nullable":false}},
          {"name":"actorUserId","sourcePath":"actorUserId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}},
          {"name":"tenantId","sourcePath":"tenantId","nullability":"NULLABLE","kotlinType":{"qualifiedName":"kotlin.Long","arguments":[],"nullable":true}}
        ]$json$::jsonb,
        '在当前事务中发布模板通知的内部输入。'
      ),
      (
        -202608202137007, 'messageTabState', '消息页签统计状态', 'MessageTabState',
        'STRUCTURE', 'INTERNAL',
        $json$[
          {"name":"existingTypes","sourcePath":"existingTypes","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Set","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false}],"nullable":false}},
          {"name":"unreadByType","sourcePath":"unreadByType","nullability":"NON_NULL","kotlinType":{"qualifiedName":"kotlin.collections.Map","arguments":[{"qualifiedName":"kotlin.String","arguments":[],"nullable":false},{"qualifiedName":"kotlin.Long","arguments":[],"nullable":false}],"nullable":false}}
        ]$json$::jsonb,
        '构造消息页签时使用的内部统计状态。'
      )
)
INSERT INTO lowcode_dto (
    id, dto_code, name, package_name, class_name, kind, visibility, source_model_id,
    selection_mode, excluded_paths, fields, target_module, status, version,
    description, create_time, update_time
)
SELECT
    dto_data.id, dto_data.dto_code, dto_data.name, 'site.addzero.biz.system.message', dto_data.class_name,
    dto_data.kind, dto_data.visibility, NULL, 'EXPLICIT', '[]'::jsonb, dto_data.fields,
    ':lib:biz:system-message', 1, 1, dto_data.description,
    TIMESTAMP '2026-08-20 21:37:00', TIMESTAMP '2026-08-20 21:37:00'
FROM dto_data
ON CONFLICT (dto_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    kind = EXCLUDED.kind,
    visibility = EXCLUDED.visibility,
    source_model_id = EXCLUDED.source_model_id,
    selection_mode = EXCLUDED.selection_mode,
    excluded_paths = EXCLUDED.excluded_paths,
    fields = EXCLUDED.fields,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    update_time = EXCLUDED.update_time;

WITH contract_data(id, contract_code, name, class_name, path, description, operations) AS (
    VALUES
      (
        -202608202137101, 'messageApplication', '消息应用服务', 'MessageApplicationService',
        '/system/user-message', '查询、读取并发送用户站内消息。',
        $json$[
          {"operationCode":"findPage","name":"分页查询用户消息","path":"/system/user-message/page","method":"GET","implementation":"SERVICE_ONLY","parameters":[],"requestBody":{"required":true,"schema":{"typeRef":{"dtoCode":"userMessagePageInput"}}},"responseBody":{"required":true,"schema":{"typeRef":{"dtoCode":"userMessagePageOutput"}}}},
          {"operationCode":"findMessage","name":"查询单条用户消息","path":"/system/user-message/get","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"types","location":"QUERY","required":false,"schema":{"type":"array","items":{"type":"string"}}}],"responseBody":{"required":false,"schema":{"typeRef":{"dtoCode":"userMessageOutput"}}}},
          {"operationCode":"findTabs","name":"查询消息页签","path":"/system/user-message/tabs","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"superAdmin","location":"QUERY","required":true,"schema":{"type":"boolean"}}],"responseBody":{"required":true,"schema":{"type":"array","items":{"typeRef":{"dtoCode":"messageTabOutput"}}}}},
          {"operationCode":"countUnread","name":"统计未读消息","path":"/system/user-message/unread-count","method":"GET","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"types","location":"QUERY","required":false,"schema":{"type":"array","items":{"type":"string"}}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int64"}}},
          {"operationCode":"markRead","name":"标记单条消息已读","path":"/system/user-message/read","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"types","location":"QUERY","required":false,"schema":{"type":"array","items":{"type":"string"}}},{"name":"actorUserId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int32"}}},
          {"operationCode":"markAllRead","name":"标记全部消息已读","path":"/system/user-message/read-all","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"types","location":"QUERY","required":false,"schema":{"type":"array","items":{"type":"string"}}},{"name":"actorUserId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":true,"schema":{"type":"integer","format":"int32"}}},
          {"operationCode":"markIdsRead","name":"按编号标记消息已读","path":"/system/user-message/update-read","method":"PUT","implementation":"SERVICE_ONLY","parameters":[{"name":"ids","location":"QUERY","required":true,"schema":{"type":"array","items":{"type":"integer","format":"int64"}}},{"name":"userId","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"actorUserId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":true,"schema":{"type":"boolean"}}},
          {"operationCode":"sendNotify","name":"发送模板通知","path":"/system/notify-template/send-notify","method":"POST","implementation":"SERVICE_ONLY","parameters":[{"name":"actorUserId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}},{"name":"tenantId","location":"QUERY","required":false,"schema":{"type":"integer","format":"int64"}}],"requestBody":{"required":true,"schema":{"typeRef":{"dtoCode":"notifyTemplateSendInput"}}},"responseBody":{"required":true,"schema":{"type":"integer","format":"int64"}}}
        ]$json$::jsonb
      ),
      (
        -202608202137102, 'noticePublishing', '通知公告发布服务', 'NoticePublishingService',
        '/system/notice', '发布通知公告并创建用户消息。',
        $json$[
          {"operationCode":"publish","name":"发布通知公告","path":"/system/notice/publish","method":"POST","implementation":"SERVICE_ONLY","callContext":true,"parameters":[{"name":"id","location":"QUERY","required":true,"schema":{"type":"integer","format":"int64"}}],"responseBody":{"required":true,"schema":{"typeRef":{"modelCode":"notice","dtoCode":""}}}}
        ]$json$::jsonb
      )
)
INSERT INTO lowcode_api_contract (
    id, contract_code, name, package_name, class_name, path, target_module,
    status, version, description, operations, create_time, update_time
)
SELECT
    contract_data.id, contract_data.contract_code, contract_data.name,
    'site.addzero.biz.system.message', contract_data.class_name, contract_data.path,
    ':lib:biz:system-message', 1, 1, contract_data.description, contract_data.operations,
    TIMESTAMP '2026-08-20 21:37:00', TIMESTAMP '2026-08-20 21:37:00'
FROM contract_data
ON CONFLICT (contract_code) DO UPDATE SET
    name = EXCLUDED.name,
    package_name = EXCLUDED.package_name,
    class_name = EXCLUDED.class_name,
    path = EXCLUDED.path,
    target_module = EXCLUDED.target_module,
    status = EXCLUDED.status,
    version = EXCLUDED.version,
    description = EXCLUDED.description,
    operations = EXCLUDED.operations,
    update_time = EXCLUDED.update_time;

UPDATE application_definition application
SET definition = jsonb_set(
        application.definition,
        '{features}',
        (
            SELECT jsonb_agg(
                CASE
                    WHEN feature.value ->> 'packageName' = 'site.addzero.biz.system.message'
                      AND feature.value ->> 'targetModule' = ':lib:biz:system-message'
                    THEN feature.value || jsonb_build_object(
                        'dtoCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'dtoCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY[
                                    'notifyTemplateSendInput', 'userMessagePageInput', 'userMessageOutput',
                                    'userMessagePageOutput', 'messageTabOutput', 'notifyMessagePublish', 'messageTabState'
                                ])
                            ) dto_codes
                        ),
                        'contractCodes', (
                            SELECT jsonb_agg(code ORDER BY code)
                            FROM (
                                SELECT jsonb_array_elements_text(COALESCE(feature.value -> 'contractCodes', '[]'::jsonb)) AS code
                                UNION SELECT unnest(ARRAY['messageApplication', 'noticePublishing'])
                            ) contract_codes
                        )
                    )
                    ELSE feature.value
                END
                ORDER BY feature.ordinality
            )
            FROM jsonb_array_elements(application.definition -> 'features')
                WITH ORDINALITY AS feature(value, ordinality)
        )
    ),
    version = application.version + 1,
    update_time = TIMESTAMP '2026-08-20 21:37:00'
WHERE EXISTS (
    SELECT 1
    FROM jsonb_array_elements(application.definition -> 'features') feature
    WHERE feature ->> 'packageName' = 'site.addzero.biz.system.message'
      AND feature ->> 'targetModule' = ':lib:biz:system-message'
);
