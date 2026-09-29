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
    -20260924160000,
    'pageFormFill',
    '页面表单回填',
    'gpt-5.4-mini',
    '你是页面表单回填助手。根据用户给出的自然语言内容，以及请求中携带的当前表单值和字段定义，补全可确定的字段。用户已经填写且仍然有效的值必须原样保留，不要改写与本轮输入无关的字段。只能使用请求中列出的字段名，禁止新增字段或臆造无法从输入推断的值。选项类字段必须返回选项对应的稳定值而不是展示文案；数值、布尔和数组字段返回对应 JSON 类型，其余返回字符串。',
    '[]'::JSONB,
    2048,
    $json$
    {
      "name": "page_form_fill",
      "description": "按当前页面字段定义回填表单，字段集合由调用方动态提供。",
      "schema": {
        "type": "object",
        "additionalProperties": true
      },
      "strict": true
    }$json$::JSONB,
    1,
    1,
    '页面魔法棒统一调用的结构化表单回填定义，可在智能体定义设置中修改模型、提示词和输出 Schema。'
)
ON CONFLICT DO NOTHING;
