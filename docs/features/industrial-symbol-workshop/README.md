# 工坊中的三维图元

范围：在图元工坊管理二维、三维图元，发布后可直接在画面工作台放置，无需重新打包。
负责人：画布、前端。状态：已实现，2026-12-14 浏览器夹具验收通过，真实库未验。[验收规格](./industrial-symbol-workshop.feature)。

沿用全局 SYMBOL 的权限、名称派生标识、修订校验、变更历史与回收站。内置设备只读，可作为新图元的起点。
三维来源为参数化设备、随包 GLB 或声明式 Vue SFC。预览与画面复用工业场景生成器。
GLB 是图元的外观来源，统一在「图元工坊 → 3D 图元 → 新建 3D 图元 → GLB 素材」中按分类浏览、搜索和预览。
桌面导轨与手机页签均不再单列模型。旧 `tool=models` 和 `tool=workshop&workshopTab=models` 链接归一到三维图元，
保留宿主参数，不改变模型标识、已发布资产或画面快照。
三维单文件组件只解析已知图形、端口和属性绑定，不在宿主执行作者脚本，不为每个设备另建 WebGL 上下文。
画面保存可重放的版本快照，旧场景与旧二维图元继续可用。运行态加载已保存的对象，不开放画面编辑。
不做：任意外链模型、任意脚本执行、生产库改写、部署和设备采集协议改造。

验收命令（宿主 ui 目录）：`node scripts/scada/run-tests.mjs '../studio/packages/biz/scada/scada-3d/tests/**/*.test.mjs'`、
`bun run test:industrial-symbol-workshop:browser`。运行记录、截图与使用示例归[三维场景包](../../../packages/biz/scada/scada-3d/frontend/graphics/industrial-symbols/README.md)。
