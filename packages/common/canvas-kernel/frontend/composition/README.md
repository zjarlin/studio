# 固定组合定义

只处理与行业无关的 JSON 树、固定资产版本身份、依赖闭包和展开预算。catalog 使用本模块验证 `SymbolDefinition.composition`；它不导入业务场景、发起网络请求或执行作者代码。

依赖定义按 code 在当前层唯一；包含关系沿祖先路径检查循环，合法的重复实例按实际展开数量计入预算。整个快照最多 4 MiB、组合深度 8、展开对象 500。JSON 边界拒绝函数、非有限数、循环对象和保留原型字段。

业务节点字段仍由消费方 scene 适配器验证。`assetVersion` 只验证身份格式，不证明访问权限或版本真实性；资产服务必须在当前租户内核验实际历史内容。

当前消费验收位于 `packages/biz/scada-kernel/frontend/graphics/composition/*.test.mjs`（模型）与 `packages/biz/scada-editor/frontend/graphics/composition/*.test.mjs`（渲染副本）；宿主的 `verify:symbol-composition` 运行模型、类型与浏览器切片。固定版本不意味着组件宿主实现被冻结；注册组件仍须由宿主提供。
