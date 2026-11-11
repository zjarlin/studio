# 前端复用包

Studio 的前端复用统一放在 `packages/{biz,system,common}/<name>`，一个包至少包含 `package.json`、`pages.ts` 与 `src/`。应用壳只保留在宿主仓库的 `ui/`，本目录不提供第二套壳。

- `common/`：与业务数据源无关的基础 UI、平台契约、工具与生成物。
- `system/`：平台自带的系统域页面与特化组件，如用户、部门、租户、字典、菜单。
- `biz/`：业务域页面与特化组件，如 IoT、SCADA、项目业务。
- 依赖方向保持单向：`biz → system | common`；`common` 不得反向依赖 `system` / `biz`，也不得 import 宿主页面或 store。

## 通用组件硬约束

- **通用组件按能力命名**：名字描述“做什么”，不描述数据来源、业务域、页面或宿主。字典下拉是 `OptionSelect`，不是 `DictSelect`；字典标签是 `TagList` / `EnumTag`，不是 `DictTag`。
- **通用组件必须下沉本目录**：与数据源无关的基础件放 `common/*`，不得在 `ui/` 与本目录各留一份；只有一个真实调用方的组件留在所属 feature 的 `components/`。
- **特化接口用二次封装**：需要 `dictType` / `userId` / `deptId` 等业务语义时，不修改通用组件，在 `system` / `biz` / 功能包写薄包装；包装层只做参数翻译，透传全部 attrs 与 slots，禁止复制通用模板。
- **完整规范**：[vue-component-convention.md](vue-component-convention.md)。

## 页面锚点声明

2026-11-06 的菜单迁移仅在已有根元素增加编译期 `v-meta` 属性，不新增模板块、状态或交互职责。对本次仅增加锚点的既有大组件保留行数例外；后续触碰功能职责仍需按组件规范拆分。辅助表单和组件不声明 `page: true`。
