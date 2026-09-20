COMMENT ON TABLE "iot_thing_model" IS '
 IoT 产品物模型。

 不继承 BaseNamed，name 不设全局唯一约束。
';
COMMENT ON COLUMN "iot_thing_model"."name" IS '
 名称。
';
