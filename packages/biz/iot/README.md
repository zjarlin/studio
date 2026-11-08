# IoT 页面包

产品与设备（单入口「左产品、右设备」）、告警配置与记录、规则引擎与数据流转、场景联动、
插件/驱动、装配与运行、接入映射与 IoT 首页的唯一实现。
工单类页面（故障/维修/保养/巡检）已从 studio 前端壳退役；巡检管理使用宿主
`ui/src/views/Inspection` 的既有页面，工单业务 API 仍在 `studio/lib/biz/iot-workorder`。

- 页面通过 [pages.ts](pages.ts) 注册，由应用壳和后端菜单 `component` 装配；
- 组件路径与后端菜单保持一致：`iot/...`、`IotProduct/index`、`IotDevice/index`；
- 包内引用统一走 `@iot/*` 别名（指向本包 `src`），宿主服务（`@/config/axios`、`@/utils/*`、`@/store/*`）仍用 `@/`；
- 只被 IoT 使用的宿主件（`DetailWorkspacePanel`、`asset-tree`、`iotDriverHealth`）已随包下沉，避免第二份副本。

业务后端在 `studio/lib/biz/iot`，驱动 SPI 与协议实现在 `studio/lib/biz/iot/*`；前端不再维护第二套实现。

## 行内操作约定

- 行内只常驻「编辑」「删除」两个基础动作（产品行给图标按钮，设备行给文本按钮），不得折叠进「更多」下拉。
- 物模型、连接、点位、试读（实时数据）都在「编辑」工作台里作为页签，行上不再给第二份入口；产品树的右键菜单与「⋯」按钮已整体移除，同一动作只在一个地方可点。
- 主次靠样式区分：危险动作 `type="danger"`，次级动作降透明度或缩小尺寸，不做「默认透明、悬停才出现」的隐形点击区。
- 操作列宽度按按钮实宽估足，不靠省略号或换行硬塞。

## 分类维护归属

- 产品分类与设备分类是同一件事（按名字分组的一棵可拖拽的树），实现只有一份： `views/iot/category/CategoryManager.vue`（树 + 行内编辑/删除 + 批量删除 + 拖拽换父级）与 `views/iot/category/CategoryForm.vue`（新增/修改 + 上级分类）。
- 两者的差异收在 `views/iot/category/category-source.ts` 的 `CategorySource` 描述里：接口前缀、文案、以及产品分类独有的排序值（设备分类的元数据 `sortProperty` 为空）。
- `IotProductCategory/index.vue` 与 `IotDeviceCategory/index.vue` 只是一层薄封装（保留是因为菜单 `component` 按这个路径解析），只声明 `kind`；不得再往回长出第二套页面、表单或详情实现。
- 行级动作与产品树一致：编辑、删除是常驻可见的图标按钮，不折叠进「更多」。

## 分类筛选约定

- 产品分类与设备分类是同一个控件：`views/iot/assets/CategoryCascader.vue`，两栏只换数据源与筛选归属，不得各写一份级联器。
- 分类是树，必须用级联选择器逐级展开，不用「缩进标签」的普通下拉：后者分不清「远程IO / DI」和「DI」。
- 选中后回显完整路径（`showAllLevels` + `/` 分隔的面包屑），筛选条件与回显是同一条路径。
- `checkStrictly: true`：父分类本身可选（筛整支），`emitPath: false`：只取末级编号做筛选值。
- 「管理分类」是同一行的图标按钮（`aria-label` 说明是产品还是设备），不另起一行，也不在控件内重复给入口。
