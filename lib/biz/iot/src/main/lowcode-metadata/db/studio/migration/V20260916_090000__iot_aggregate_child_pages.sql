-- 子页结构由元数据生成，宿主面板只承担不可推导的装配与设备操作。
UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{detailWorkspace,tabs}',
    '[{"tabCode":"models","label":"模型与装配","source":"CUSTOM_PANEL","componentKey":"iot.assembly.models"},
      {"tabCode":"connections","label":"连接与点位","source":"CUSTOM_PANEL","componentKey":"iot.assembly.connections"},
      {"tabCode":"behaviors","label":"动作与事件","source":"CUSTOM_PANEL","componentKey":"iot.assembly.behaviors"},
      {"tabCode":"simulation","label":"模拟调试","source":"CUSTOM_PANEL","componentKey":"iot.assembly.simulation"}]'::jsonb),version=version+1
WHERE model_code='iotProduct';
UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{detailWorkspace,tabs}',
    '[{"tabCode":"models","label":"模型与装配","source":"CUSTOM_PANEL","componentKey":"iot.assembly.models"},
      {"tabCode":"connections","label":"连接与点位","source":"CUSTOM_PANEL","componentKey":"iot.assembly.connections"},
      {"tabCode":"behaviors","label":"动作与事件","source":"CUSTOM_PANEL","componentKey":"iot.assembly.behaviors"},
      {"tabCode":"observations","label":"实时采集与控制","source":"CUSTOM_PANEL","componentKey":"iot.assembly.observations"},
      {"tabCode":"history","label":"采集历史","source":"REST_PAGE","path":"/iot/device/assembly/history-page","queryParameter":"id","columns":[{"propertyPath":"sample.key","label":"属性"},{"propertyPath":"sample.value","label":"值"},{"propertyPath":"sample.rawValue","label":"原始值"},{"propertyPath":"sample.quality","label":"质量"},{"propertyPath":"sampledAt","label":"采集时间"},{"propertyPath":"sample.error","label":"错误"}]},
      {"tabCode":"simulation","label":"模拟调试","source":"CUSTOM_PANEL","componentKey":"iot.assembly.simulation"}]'::jsonb),version=version+1
WHERE model_code='iotDevice';
