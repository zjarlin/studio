ALTER TABLE "iot_maintenance_task" ADD COLUMN IF NOT EXISTS "order_no" VARCHAR(255);
COMMENT ON TABLE "iot_maintenance_task" IS '
 IoT 保养任务

 保养任务由维保计划按周期生成，表示某一次具体要执行的维保
';
COMMENT ON COLUMN "iot_maintenance_task"."complete_time" IS '
 维保完成时间
';
COMMENT ON COLUMN "iot_maintenance_task"."completed_by" IS '
 完成人。维保任务完成时的操作人
';
COMMENT ON COLUMN "iot_maintenance_task"."duration_seconds" IS '
 本次维保耗时，单位：秒
';
COMMENT ON COLUMN "iot_maintenance_task"."handle_content" IS '
 本次维保执行的清单项（从 itemChecklist 中勾选的项）
';
COMMENT ON COLUMN "iot_maintenance_task"."handler_mobile" IS '
 负责人联系方式
';
COMMENT ON COLUMN "iot_maintenance_task"."handler_name" IS '
 负责人
';
COMMENT ON COLUMN "iot_maintenance_task"."images" IS '
 维保图片
';
COMMENT ON COLUMN "iot_maintenance_task"."item_checklist" IS '
 维保项目清单
';
COMMENT ON COLUMN "iot_maintenance_task"."maintenance_plan_id" IS '
 维保计划
';
COMMENT ON COLUMN "iot_maintenance_task"."maintenance_result" IS '
 维保情况
';
COMMENT ON COLUMN "iot_maintenance_task"."notice" IS '
 注意事项
';
COMMENT ON COLUMN "iot_maintenance_task"."order_no" IS '
 工单编号
';
COMMENT ON COLUMN "iot_maintenance_task"."planned_time" IS '
 计划维保时间
';
COMMENT ON COLUMN "iot_maintenance_task"."standard" IS '
 维保标准
';
COMMENT ON COLUMN "iot_maintenance_task"."task_status" IS '
 维保任务状态
';
COMMENT ON COLUMN "iot_maintenance_task"."tools" IS '
 所需工具与配件
';
