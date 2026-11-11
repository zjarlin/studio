# 规则功能包（@zjarlin/iot-rule-ui）

一个功能一个包、一个依赖一次性组装：宿主加一条
`"@zjarlin/iot-rule-ui": "link:../studio/packages/biz/iot-rule"`，规则引擎页与数据桥接页
（含各自的表单、配置子表单与规则默认值纯函数）一起可用。

```
pages.ts                              页面入口
src/views/iot/rule/public.ts          公开入口：规则/桥接接口与默认值工厂
src/views/iot/rule/engine/            规则引擎（列表 + 表单 + 条件/动作/模拟面板 + api.ts）
src/views/iot/rule/databridge/        数据桥接（列表 + 表单 + 各 MQ/HTTP 配置子表单 + api.ts）
```

## 边界

- 页面由后端菜单 `component`（`iot/rule/engine/index`、`iot/rule/databridge/index`）解析。
- 其他功能/宿主只能用 `views/iot/rule/public`，不得直连 `engine/**`、`databridge/**` 内部文件；
  `node scripts/shell-thin/reach.mjs --feature-packages` 会报错。
- 表单组件保持切片私有：拆分明细见 `src/views/iot/rule/engine/README.md`。
