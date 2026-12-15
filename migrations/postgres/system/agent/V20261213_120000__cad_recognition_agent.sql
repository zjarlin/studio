-- CAD 导入分步表单的 AI 复核：把 P&ID 位号映射到组态图元库的设备族 code。
--
-- 这是一个可选步骤：调用方把规则推断出的 candidates 与 allowedCodes 发给
-- /agent/structured-output，模型只返回有把握的 {tag, code}，几何仍由本地
-- cadGraphicsOf 确定性生成；没有这条定义时前后端仍可导入，只是 AI 复核 404。
--
-- 模型固定 free（sub2api 侧配置），提示词与 strict Schema 与运行期已验收的
-- 定义逐字一致。id 取负数避免与雪花 ID 冲突；ON CONFLICT 保留用户改过的定义。
INSERT INTO "platform_agent_definition" (
    "id",
    "agent_code",
    "name",
    "model_code",
    "instructions",
    "tool_codes",
    "max_output_tokens",
    "structured_output",
    "status",
    "version",
    "description"
)
VALUES (
    -20261213000001,
    'cadRecognition',
    'CAD 图元识别',
    'free',
    $text$你是工业 P&ID 图元识别助手。输入对象里有 objects（每个对象含 tag 位号、name 中文名称、当前规则推断 code）与 allowedCodes（允许的设备族 code）。请为每个位号选择最合适的设备族 code。只能返回 allowedCodes 里的值；无法判断或没有把握的对象不要返回。只输出 JSON，不要解释。$text$,
    '[]'::JSONB,
    2048,
    $json$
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
}
$json$::JSONB,
    1,
    1,
    'CAD 导入分步表单的 AI 复核定义；模型固定使用 sub2api 的 free。'
)
ON CONFLICT DO NOTHING;
