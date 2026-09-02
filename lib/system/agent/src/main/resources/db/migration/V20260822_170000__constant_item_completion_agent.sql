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
    -20260822141900,
    'constantItemCompletion',
    '常量项补全',
    'gpt-5-mini',
    '根据输入中的功能、常量组和当前常量草稿补全一条强类型常量。用户已填写的值必须原样保留；根据值推断 STRING、INT、LONG 或 BOOLEAN。name 使用大写下划线常量命名，description 使用简洁准确的中文说明。输入中的默认类型可能只是编辑器初始值，应以实际值语义为准。不得生成输入未要求的其他常量。',
    '[]'::JSONB,
    512,
    $json$
    {
      "name": "constant_item_completion",
      "description": "补全一条低代码强类型常量。",
      "schema": {
        "type": "object",
        "properties": {
          "name": {
            "type": "string",
            "description": "大写下划线常量名"
          },
          "type": {
            "type": "string",
            "enum": ["STRING", "INT", "LONG", "BOOLEAN"]
          },
          "value": {
            "type": "string",
            "description": "与用户输入完全一致的常量值"
          },
          "description": {
            "type": "string",
            "description": "常量的中文说明"
          }
        },
        "required": ["name", "type", "value", "description"],
        "additionalProperties": false
      },
      "strict": true
    }$json$::JSONB,
    1,
    1,
    '供 Studio 常量编辑器和其他页面魔法棒调用，可在智能体定义设置中修改提示词、模型和输出 Schema。'
)
ON CONFLICT DO NOTHING;
