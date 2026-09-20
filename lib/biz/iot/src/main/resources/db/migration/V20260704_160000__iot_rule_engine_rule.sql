CREATE TABLE IF NOT EXISTS "iot_rule_engine_rule" (
  "create_time" TIMESTAMP NOT NULL,
  "update_time" TIMESTAMP,
  "id" BIGINT NOT NULL,
  "updater" BIGINT,
  "creator" BIGINT,
  "deleted" INTEGER NOT NULL,
  "tenant_id" BIGINT,
  "remark" VARCHAR(255),
  "status" INTEGER NOT NULL,
  "rule_code" VARCHAR(255) NOT NULL,
  "rule_name" VARCHAR(255) NOT NULL,
  "trigger_when" JSONB NOT NULL,
  "disable_when" JSONB,
  PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "uk_iot_rule_engine_rule_code" ON "iot_rule_engine_rule" ("rule_code");

COMMENT ON TABLE "iot_rule_engine_rule" IS 'IoT 规则引擎规则';
COMMENT ON COLUMN "iot_rule_engine_rule"."rule_code" IS '规则编码';
COMMENT ON COLUMN "iot_rule_engine_rule"."rule_name" IS '规则名称';
COMMENT ON COLUMN "iot_rule_engine_rule"."trigger_when" IS '触发表达式';
COMMENT ON COLUMN "iot_rule_engine_rule"."disable_when" IS '禁用表达式';

WITH rules(id, rule_code, rule_name, trigger_when) AS (
    VALUES
        (9500001, 'GLASS_COATING_OVER_15_TARGETS_180_LOAD_RULE', '镀膜线 15 个以上靶与 180 负载生产约束', '{"type":"group","operator":"AND","children":[{"type":"condition","subject":"镀膜线","field":"靶数","operator":"GT","value":15,"values":[]},{"type":"condition","subject":"180夹层线","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"15M180钢化炉","field":"状态","operator":"EQ","value":"保温","values":[]},{"type":"group","operator":"AT_MOST_ONE","children":[{"type":"condition","subject":"180均质炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"225B50钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"OR","children":[{"type":"group","operator":"NOT","children":[{"type":"condition","subject":"180高压釜","field":"状态","operator":"EQ","value":"生产","values":[]}],"threshold":null,"min":null,"max":null},{"type":"condition","subject":"180高压釜","field":"电流监测允许生产","operator":"EQ","value":true,"values":[]}],"threshold":null,"min":null,"max":null}],"threshold":null,"min":null,"max":null}'::jsonb),
        (9500002, 'GLASS_COATING_UNDER_14_TARGETS_180_LOAD_RULE', '镀膜线 14 个以下靶与 180 高压釜生产约束', '{"type":"group","operator":"AND","children":[{"type":"condition","subject":"镀膜线","field":"靶数","operator":"LT","value":15,"values":[]},{"type":"condition","subject":"180夹层线","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"180高压釜","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"15M180钢化炉","field":"状态","operator":"EQ","value":"保温","values":[]},{"type":"group","operator":"AT_MOST_ONE","children":[{"type":"condition","subject":"180均质炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"225B50钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]}],"threshold":null,"min":null,"max":null}],"threshold":null,"min":null,"max":null}'::jsonb),
        (9500003, 'GLASS_STATION_1_SHARED_OUTLET_TEMPERING_RULE', '一号站三台 B50/Z8018 钢化炉共用出线开关约束', '{"type":"group","operator":"AND","children":[{"type":"group","operator":"NOT_ALL","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"升温","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"升温","values":[]},{"type":"condition","subject":"225B50钢化炉","field":"状态","operator":"EQ","value":"升温","values":[]}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"EXACTLY_ONE","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"225B50钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"AT_MOST_ONE","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"吹风","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"吹风","values":[]},{"type":"condition","subject":"225B50钢化炉","field":"状态","operator":"EQ","value":"吹风","values":[]}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"AT_MOST_ONE","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"炉内有玻璃","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"炉内有玻璃","values":[]},{"type":"condition","subject":"225B50钢化炉","field":"状态","operator":"EQ","value":"炉内有玻璃","values":[]}],"threshold":null,"min":null,"max":null}],"threshold":null,"min":null,"max":null}'::jsonb),
        (9500004, 'GLASS_15B50_22Z8018_SHARED_CABLE_RULE', '15B50 与 22Z8018(25) 共用电缆生产约束', '{"type":"group","operator":"AND","children":[{"type":"group","operator":"AT_MOST_ONE","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"AT_MOST_ONE","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"吹风","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"吹风","values":[]}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"AT_MOST_ONE","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"炉内有玻璃","values":[]},{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"炉内有玻璃","values":[]}],"threshold":null,"min":null,"max":null}],"threshold":null,"min":null,"max":null}'::jsonb),
        (9500005, 'GLASS_15M180_22Z8018_SHARED_SWITCH_RULE', '15M180 与 22Z8018(25) 共用 1# 过渡柜开关约束', '{"type":"group","operator":"AND","children":[{"type":"group","operator":"OR","children":[{"type":"group","operator":"NOT","children":[{"type":"condition","subject":"15M180钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"AND","children":[{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"保温","values":[]}],"threshold":null,"min":null,"max":null}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"OR","children":[{"type":"group","operator":"NOT","children":[{"type":"condition","subject":"22Z8018(25)钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"AND","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"保温","values":[]},{"type":"condition","subject":"15M180钢化炉","field":"状态","operator":"EQ","value":"保温","values":[]}],"threshold":null,"min":null,"max":null}],"threshold":null,"min":null,"max":null},{"type":"group","operator":"AT_MOST_ONE","children":[{"type":"condition","subject":"15B50钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]},{"type":"condition","subject":"15M180钢化炉","field":"状态","operator":"EQ","value":"生产","values":[]}],"threshold":null,"min":null,"max":null}],"threshold":null,"min":null,"max":null}'::jsonb)
)
INSERT INTO "iot_rule_engine_rule" (
    "id",
    "create_time",
    "update_time",
    "updater",
    "creator",
    "deleted",
    "tenant_id",
    "remark",
    "status",
    "rule_code",
    "rule_name",
    "trigger_when",
    "disable_when"
)
SELECT
    id,
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP,
    NULL,
    NULL,
    0,
    NULL,
    '玻璃产线协同生产规则',
    0,
    rule_code,
    rule_name,
    trigger_when,
    NULL
FROM rules
ON CONFLICT ("rule_code") DO UPDATE SET
    "rule_name" = EXCLUDED."rule_name",
    "trigger_when" = EXCLUDED."trigger_when",
    "disable_when" = EXCLUDED."disable_when",
    "remark" = EXCLUDED."remark",
    "status" = EXCLUDED."status",
    "deleted" = EXCLUDED."deleted",
    "update_time" = CURRENT_TIMESTAMP;
