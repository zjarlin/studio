-- 系统运行时字典的 Studio 元数据快照。
-- 字典项仍可由业务数据库维护；这里提供生成器和 Studio 字典工作台的默认定义。
INSERT INTO ${studioSchema}.lowcode_dictionary (
    id,
    owner_model_id,
    dictionary_code,
    name,
    generate_enum,
    enum_class_name,
    enum_storage,
    status
)
VALUES
    (-202609020900001, -5025, 'common_status', '系统状态', FALSE, NULL, 'NAME', 1),
    (-202609020900002, -5025, 'system_notice_level', '通知公告级别', FALSE, NULL, 'NAME', 1),
    (-202609020900003, -5025, 'system_notice_publish_status', '发布状态', FALSE, NULL, 'NAME', 1),
    (-202609020900004, -5025, 'system_notice_type', '通知公告类型', FALSE, NULL, 'NAME', 1),
    (-202609020900005, -5025, 'system_sms_receive_status', '短信接收状态', FALSE, NULL, 'NAME', 1),
    (-202609020900006, -5025, 'system_sms_send_status', '短信发送状态', FALSE, NULL, 'NAME', 1),
    (-202609020900007, -5025, 'system_sms_template_type', '短信模板类型', FALSE, NULL, 'NAME', 1),
    (-202609020900008, -5025, 'system_user_message_read_status', '用户消息已读状态', FALSE, NULL, 'NAME', 1),
    (-202609020900009, -5025, 'system_user_message_type', '用户消息类型', FALSE, NULL, 'NAME', 1),
    (-202609020900010, -5025, 'system_user_sex', '用户性别', FALSE, NULL, 'NAME', 1)
ON CONFLICT (dictionary_code) DO UPDATE SET
    owner_model_id = EXCLUDED.owner_model_id,
    name = EXCLUDED.name,
    generate_enum = EXCLUDED.generate_enum,
    enum_class_name = EXCLUDED.enum_class_name,
    enum_storage = EXCLUDED.enum_storage,
    status = EXCLUDED.status,
    update_time = CURRENT_TIMESTAMP;

DELETE FROM ${studioSchema}.lowcode_dictionary_item item
USING ${studioSchema}.lowcode_dictionary dictionary
WHERE item.dictionary_id = dictionary.id
  AND dictionary.dictionary_code IN (
      'common_status',
      'system_notice_level',
      'system_notice_publish_status',
      'system_notice_type',
      'system_sms_receive_status',
      'system_sms_send_status',
      'system_sms_template_type',
      'system_user_message_read_status',
      'system_user_message_type',
      'system_user_sex'
  );

INSERT INTO ${studioSchema}.lowcode_dictionary_item (
    id,
    dictionary_id,
    order_no,
    value,
    label,
    enum_name,
    status
)
SELECT item.id, dictionary.id, item.order_no, item.value, item.label, NULL, 1
FROM (
    VALUES
        (-202609020901001, 'common_status', 1, '0', '关闭'),
        (-202609020901002, 'common_status', 2, '1', '开启'),
        (-202609020901011, 'system_notice_level', 1, '0', '普通'),
        (-202609020901012, 'system_notice_level', 2, '1', '重要'),
        (-202609020901013, 'system_notice_level', 3, '2', '紧急'),
        (-202609020901021, 'system_notice_publish_status', 1, '0', '未发布'),
        (-202609020901022, 'system_notice_publish_status', 2, '1', '已发布'),
        (-202609020901031, 'system_notice_type', 1, 'notice', '通知'),
        (-202609020901032, 'system_notice_type', 2, 'announcement', '公告'),
        (-202609020901041, 'system_sms_receive_status', 1, '0', '等待结果'),
        (-202609020901042, 'system_sms_receive_status', 2, '10', '接收成功'),
        (-202609020901043, 'system_sms_receive_status', 3, '20', '接收失败'),
        (-202609020901051, 'system_sms_send_status', 1, '0', '初始化'),
        (-202609020901052, 'system_sms_send_status', 2, '10', '发送成功'),
        (-202609020901053, 'system_sms_send_status', 3, '20', '发送失败'),
        (-202609020901054, 'system_sms_send_status', 4, '30', '不发送'),
        (-202609020901061, 'system_sms_template_type', 1, '1', '验证码'),
        (-202609020901062, 'system_sms_template_type', 2, '2', '通知'),
        (-202609020901063, 'system_sms_template_type', 3, '3', '营销'),
        (-202609020901071, 'system_user_message_read_status', 1, 'false', '未读'),
        (-202609020901072, 'system_user_message_read_status', 2, 'true', '已读'),
        (-202609020901081, 'system_user_message_type', 1, 'all', '全部'),
        (-202609020901082, 'system_user_message_type', 2, 'dispatch', '调度任务'),
        (-202609020901083, 'system_user_message_type', 3, 'maintenance', '保养任务'),
        (-202609020901084, 'system_user_message_type', 4, 'repair', '维修任务'),
        (-202609020901085, 'system_user_message_type', 5, 'inspection', '巡检任务'),
        (-202609020901086, 'system_user_message_type', 6, 'notice', '通知'),
        (-202609020901087, 'system_user_message_type', 7, 'announcement', '公告'),
        (-202609020901091, 'system_user_sex', 1, '1', '男'),
        (-202609020901092, 'system_user_sex', 2, '2', '女')
) AS item(id, dictionary_code, order_no, value, label)
INNER JOIN ${studioSchema}.lowcode_dictionary dictionary
    ON dictionary.dictionary_code = item.dictionary_code;
