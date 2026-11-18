# 复合图元

本目录把业务画面适配成可复用图元，不创建第二套资产存储。

## 固定契约

- `SymbolDefinition.composition = { version: 1, scene, definitions }`，与 template/html/svg/chart/component 互斥。
- `scene` 是局部坐标的版本 1 DrawingScene；`definitions` 是该层节点所引用的完整 SymbolDefinition 快照，每个 code 唯一，包含传递的 composition。该层节点不能再内嵌 symbolSnapshot。
- `SymbolDefinition.assetVersion?: { id: string, revision: number }` 是来自资产 API 的身份。内置定义不带此字段；custom\_ 依赖必须携带同租户真实资产版本，后端核验快照内容。新定义保存时不携带自身 assetVersion。
- `DrawingNode.symbolSnapshot?: SymbolDefinition` 固定实例的完整定义；其 code 必须等于 node.symbol。新插入复合图元必须固定快照；旧节点省略时仍按旧目录解析。
- 最大嵌套深度 8，展开对象 500，依赖每层 500，连线每层 1000，整个快照 JSON 4 MiB。包含环按 code 路径拒绝；不同分支重复引用合法。
- 组合内容尺寸最大 8192；普通图元仍为 16..1024。局部场景宽高至少 320×240，以复用既有画面验证。
- 首个切片中外部连线和画面状态引用必须逐项显式移除才能保存。未完成公开接口映射、私有状态和事件运行前，不将这些行为默认为可执行，也不将阶段 A 标记完成。

## 适配 API

`createCompositionSymbol(scene, catalog, {code, name, ids?, removeDependencies?: string[]})` 返回验证后的定义。ids 省略表示全部，包含节点和形状标识。源 scene 永不改变。

`compositionDependencies(scene, ids?)` 返回 `{path, kind, description}[]`，path 是精确字段/连线定位，向导明确勾选后将 path 交给 removeDependencies。

`validateCompositionScene(definition)` 递归调用既有 scene 校验，不允许保存过程中静默删字段或修正坐标。

`nodeSymbol(node, catalog)` 统一优先解析 symbolSnapshot。

`compositionLayers(scene, catalog, {hasComponent?})` 只创建渲染副本，返回分层场景、父实例映射和带路径的诊断。缺失依赖、未注册组件、损坏子场景、包含环及超限只占位当前分支；正常兄弟继续展开，源文档不修改。无法解析的连接从渲染副本省略并报告。此容错不放宽保存校验。

测试：在 182 隔离目录运行 `node --test studio/packages/biz/scada-kernel/frontend/graphics/composition/*.test.mjs studio/packages/biz/scada-editor/frontend/graphics/composition/*.test.mjs`。浏览器和后端证据另见 feature 文档；模型测试不代表这些验收已通过。
