-- 旧产品没有 detailWorkspace 父节点，必须整体建立，不能依赖 jsonb_set 自动创建中间层。
UPDATE lowcode_model SET route_config=jsonb_set(route_config,'{detailWorkspace}',
    '{"summary":[{"propertyPath":"name","label":"产品名称"},{"propertyPath":"productKey","label":"产品标识"},{"propertyPath":"category.name","label":"产品分类"},{"propertyPath":"model","label":"产品型号"}],
      "tabs":[{"tabCode":"models","label":"模型与装配","source":"CUSTOM_PANEL","componentKey":"iot.assembly.models"},
        {"tabCode":"connections","label":"连接与点位","source":"CUSTOM_PANEL","componentKey":"iot.assembly.connections"},
        {"tabCode":"behaviors","label":"动作与事件","source":"CUSTOM_PANEL","componentKey":"iot.assembly.behaviors"},
        {"tabCode":"simulation","label":"模拟调试","source":"CUSTOM_PANEL","componentKey":"iot.assembly.simulation"}]}'::jsonb),version=version+1
WHERE model_code='iotProduct';
