-- SQLite 单机库补齐 CAD 图元识别定义。
--
-- 为什么需要一条 SQLite 单边迁移：PostgreSQL 侧由 V20261213_120000 写入，
-- SQLite baseline 没有该种子。单机包打开 CAD 导入向导时 AI 复核会 404；
-- 规则识别、预览与导入不受影响，所以后端不会因此启动失败，问题容易被漏掉。
-- 只补数据，不建表、不改列；INSERT OR IGNORE 保留用户改过的同名定义。
INSERT OR IGNORE INTO "platform_agent_definition" (
    "id", "create_time", "agent_code", "name", "model_code", "instructions",
    "tool_codes", "max_output_tokens", "structured_output", "status", "version", "description"
) VALUES (
    -20261213000001, CURRENT_TIMESTAMP, 'cadRecognition', 'CAD 图元识别', 'free',
    '你是工业 P&ID 图元识别助手。输入对象里有 objects（每个对象含 tag 位号、name 中文名称、当前规则推断 code）与 allowedCodes（允许的设备族 code）。请为每个位号选择最合适的设备族 code。只能返回 allowedCodes 里的值；无法判断或没有把握的对象不要返回。只输出 JSON，不要解释。',
    '[]', 2048,
    '
    {
      "name": "cad_recognition",
      "schema": {
        "type": "object",
        "required": ["items"],
        "properties": {
          "items": {
            "type": "array",
            "items": {
              "type": "object",
              "required": ["tag", "code"],
              "properties": {
                "tag": { "type": "string" },
                "code": { "type": "string" }
              },
              "additionalProperties": false
            }
          }
        },
        "additionalProperties": false
      },
      "strict": true,
      "description": "把 CAD 位号与设备名称映射到组态图元库的设备族 code。"
    }',
    1, 1, 'CAD 导入分步表单的 AI 复核定义；模型固定使用 sub2api 的 free。'
);
