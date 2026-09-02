INSERT INTO ${studioSchema}.lowcode_function (
    id,
    feature_id,
    function_code,
    name,
    language,
    parameter_names,
    dependencies,
    body,
    status
)
VALUES (
    -202609020910001,
    -202608221200006,
    'mail.renderTemplate',
    '渲染邮件模板',
    'JEXL',
    '["params", "template"]'::JSONB,
    '[]'::JSONB,
    $function$
var rendered = input.template == null ? '' : input.template.toString();
for (var entry : input.params.entrySet()) {
    var text = entry.value == null ? '' : entry.value.toString();
    rendered = rendered.replace('$' + '{' + entry.key + '}', text).replace('{' + entry.key + '}', text);
}
return rendered;
$function$,
    1
)
ON CONFLICT (function_code) DO UPDATE SET
    feature_id = EXCLUDED.feature_id,
    name = EXCLUDED.name,
    language = EXCLUDED.language,
    parameter_names = EXCLUDED.parameter_names,
    dependencies = EXCLUDED.dependencies,
    body = EXCLUDED.body,
    status = EXCLUDED.status,
    update_time = CURRENT_TIMESTAMP;
