# Vue 组件通用化命名与二次封装约定（vue-component-convention）

> 适用范围：`ui/`、`studio/packages/**` 以及所有 Vue 3 SFC / TSX 组件。
>
> 强制级别：**新增代码必须满足；存量代码按“触碰即迁移”执行**。修改一个不符合本约定的组件时，必须在同一次改动里完成拆分或改名，不得以“历史代码本来如此”为由继续加业务名或复制模板。
>
> 关联规范：组件粒度与可读性见 `docs/frontend-design-spec.md`；界面入口唯一见根 `AGENTS.md`；本文件只解决三件事：**通用组件怎么命名、放在哪、特化接口怎么包**。

## 1. 一句话规则

**通用组件按“做什么”命名，不按“给谁用、数据从哪来”命名；业务特化接口不修改通用组件，另写一个只做参数翻译和 attrs/slots 透传的薄包装。**

## 2. 三个概念

| 概念 | 定义 | 归属 |
|---|---|---|
| 通用组件 | 与业务数据源、租户、页面位置无关，换一个数据源不需要改组件代码 | `studio/packages/common/*` |
| 特化接口 | 对外暴露业务语义参数，如 `dictType`、`userId`、`deptId`、`tenantId`、`productId` | `studio/packages/system/*`、`studio/packages/biz/*` 或功能包 |
| 二次封装 | 一个薄 SFC，把特化参数翻译成通用组件的通用 props，并原样透传 attrs、事件与 slots | 特化接口所在层 |

判定顺序：

```text
需要复用一段 UI
├─ 只有当前页面用
│  └─ 留在该功能的 components/，不提升
├─ 多个页面/包用，且与业务数据源无关
│  └─ 通用组件：studio/packages/common/*
│     └─ 名字用能力词，props 用 options/value/load 等通用语义
└─ 多个页面/包用，但接口是业务语义（dictType/userId/deptId/productId）
   └─ 先做/复用通用组件，再在 system / biz / 功能包写薄包装
```

## 3. 硬约束

### 3.1 通用组件命名

1. **名字描述能力或形态，不描述数据来源**：`OptionSelect`、`RemoteSelect`、`EntitySelect`、`TreeSelect`、`TagList`、`FilterBar`、`DataTable`、`ActionBar`。
2. **通用层禁止出现业务域名词**：`Dict`、`User`、`Dept`、`Tenant`、`Role`、`Iot`、`Device`、`Product`、`Scada`、`Alarm`、`Report`、`Order` 等。它们只能出现在特化包装层。`Menu` 作为通用导航形态可以使用（如 `NavigationMenu`），但 `SystemMenu`、`MenuManagement` 这类系统域语义不得进入通用层。
3. **通用层禁止出现页面名、宿主名、位置名**：`Login`、`Dashboard`、`Sidebar`、`Fullscreen`、`Mobile`、`Web`、`Desktop` 不得作为通用组件的区分词；位置差异用插槽、页面组合或语义化 props（`dense`、`readonly`）表达。
4. **props / events / slots 同样必须泛化**：用 `options`、`modelValue`、`labelKey`、`valueKey`、`disabledKey`、`load`、`loading`、`search`、`clear`，不得用 `dictType`、`userId`、`deptId`、`tenantId`、`productId`。
5. **目录名、文件名、导出名、`defineOptions({ name })` 四处必须能对上**，避免同一个组件在 import 路径、DevTools 和文档里出现三套名字。分工是固定的：**目录与包标识用 kebab-case，组件名用 PascalCase**——普通组件是 `dict-tag/DictTag.vue`、高阶组合件是 `high-level/content-wrap/ContentWrap.vue`；不使用 `index.vue`，文件式路由的 `views/**/index.vue` 保持路由约定。这条已由 `bun run test:naming` 强制（包名、组件目录、`.vue` 文件名、`defineOptions({ name })` 四处一起查）。同一道门禁还要求**目录名不带大写**：`components/**` 与 `system-services/**` 的目录名会原样进入 import 说明符，`views/**` 的页面目录名会原样成为页面键（也就是后端 `system_menu.component` 的值），三者都属于包标识，没有例外目录。页面目录改名要连带一条改 `system_menu.component` 的迁移（样例见 `backend-ts/migrations/host/postgres/V20261125_100000__menu_component_kebab_case.sql`），做法记在 `scripts/naming-check/README.md`。
6. **一个名字只表达一个职责**：不要用 `And`、`With`、`Manager`、`Helper` 把多个职责塞进一个名字；出现组合词时优先拆分组件。
7. **禁止在通用层用别名把业务名指向通用组件**：例如在 `common` 里写 `export { OptionSelect as DictSelect }`。迁移期确实需要兼容旧导出时，只能保留**一个实现**，并在 JSDoc 上标 `@deprecated`，注明迁移目标与删除条件。
8. **不把“模式”写进名字**：不要 `DictSelectForForm`、`UserSelectInDialog`；特化场景用包装层或页面组合解决。

推荐 / 禁止对照：

| 场景 | 通用层错误命名 | 通用层正确命名 | 特化包装层 |
|---|---|---|---|
| 字典下拉 | `DictSelect` | `OptionSelect` | `DictSelect` |
| 字典标签 | `DictTag` | `TagList` / `EnumTag` | `DictTag` |
| 用户选择 | `UserSelect` | `EntitySelect` / `RemoteSelect` | `UserSelect` |
| 部门树选择 | `DeptTreeSelect` | `TreeSelect` | `DeptTreeSelect` |
| 租户表格 | `TenantTable` | `DataTable` | `TenantTable` |
| 设备卡片 | `IotDeviceCard` | `SummaryCard` / `EntityCard` | `DeviceCard` |
| 组态工具条 | `ScadaToolbar` | `ActionBar` / `Toolbar` | `ScadaToolbar` |

**导出入口**：只暴露一个实现模块时，不另建只做转导出的文件。包的 `exports` 直接映射到实现；单个 Vue 组件默认导入。需要从多个实现模块聚合有意公开的组件、类型或工具时，可以保留真实的聚合入口。

### 3.2 放置位置

| 组件性质 | 放置位置 | 说明 |
|---|---|---|
| 与领域无关的基础 UI 原子件 | `studio/packages/common/ui-kit/frontend/components/<component-name>/` | 跨应用、跨功能复用；不得 import 宿主 store / 字典 / 用户 API |
| 高阶组合件（只提供结构 / 插槽 / 门） | `studio/packages/common/ui-kit/frontend/components/high-level/<component-name>/` | 换一个业务后模板里除插槽与结构不剩东西：权限门、内容外壳、集合矩阵、注册表解析器、整页兜底 |
| 与平台契约有关但仍跨业务 | `studio/packages/common/<package>/frontend/components/` | 依赖元数据、权限等公开契约，不依赖具体业务页面 |
| 系统域特化 | `studio/packages/system/system-<feature>/frontend/components/` | 用户、部门、租户、字典、菜单等 |
| 业务域特化 | `studio/packages/biz/<package>/frontend/**/components/` | IoT、SCADA、项目业务等 |
| 单页面局部件 | 所属 feature 的 `components/` | 只有一个真实调用方时不得提前提升 |
| 应用壳专属 | `ui/src/components/` | 只放布局、登录、壳级装配；不得把事实通用件长期留在这里 |

补充：

- **通用组件必须下沉到 `studio/packages`**，不得在 `ui/` 与 `studio/packages` 各维护一份。
- 第二个真实调用方出现前，组件留在功能目录；出现第二个调用方时，先判断它是否真的通用，再提升，不靠复制解决。
- 依赖方向保持单向：`biz → system | common`；`common` 不得反向 import `system` / `biz`，也不得 import 宿主页面。

`ui-kit/frontend/components/` 的 `high-level/` 是**唯一允许的子分组**，判据是「组件自己还剩什么」：

- 只剩「要不要创建子树」→ `Auth`；只剩外壳与插槽 → `ContentWrap` / `ContentCard` / `CardMatrix`；
  只剩注册表解析 → `DetailWorkspacePanel`；整页级兜底 → `RouteFallback`。这些进 `high-level/`。
- 自带控件、图元、动作按钮或交互状态 → 留在 `components/<component-name>/`。`Dialog` / `Drawer` 虽然内容全是插槽，
  但标题栏、全屏与关闭动作是它们自己的，属于控件而不是组合件。
- 分组只有一层，`high-level/` 自身不是组件（没有源码、没有截图、不进组件索引）；再需要一层说明应当拆成独立包。
  组件文档门禁 `bun run test:component-docs` 按这个规则收集单元，并在包级 README 里按**真实路径**校验索引。

### 3.3 二次封装（特化接口）

> 示例中的 `OptionSelect` / `TagList` 是目标通用组件名；存量迁移完成前按实际通用组件名替换，不要反过来把 `DictSelect` 当作通用组件继续扩展。

特化接口必须满足以下全部条件：

1. **只做翻译**：把 `dictType` / `userId` / `deptId` 等特化参数翻译成通用组件的 `options` / `load` / `value` 等通用 props。
2. **原样透传 attrs**：`class`、`style`、`id`、`aria-*`、`data-*`、`v-model` 产生的 `modelValue` / `onUpdate:modelValue`、原生事件监听全部透传。
3. **原样透传 slots**：默认插槽、具名插槽、作用域插槽全部透传，不得逐个枚举已知插槽。
4. **不复制模板**：包装层不得重新实现下拉、标签、表格、弹窗等通用组件的模板或交互。
5. **不重新声明通用组件的全部 props**：只声明本层真正消费的特化 props；其余留在 attrs 中自动透传。若声明了与通用组件同名的 prop，它会被本层消费而不再自动透传，必须显式传给通用组件。
6. **不 import 通用组件内部文件**：只从包公开入口 import，单组件使用在 `exports` 中声明的子路径；宿主源码别名只指向公开组件文件，不跨包引用私有 `src/` 实现。
7. **不按页面/宿主分支**：包装层不得出现 `mode="sidebar"`、`variant="page"`、`if (isDesktop)` 这类分支；这些差异属于页面组合。
8. **体量控制**：包装层通常不超过 60 行；超过 100 行说明它在做业务编排或复制 UI，应拆分或把逻辑下沉为 composable / 纯函数。
9. **`inheritAttrs: false` 必须显式声明**：既然手动透传 attrs，就关闭自动继承，避免 attrs 被应用两次（重复 class、重复事件）。
10. **一个特化接口只包一个通用组件**：不要把多个通用组件、工具栏、状态栏塞进同一个包装层。

#### 3.3.1 纯透传包装（参考图中的二次封装格式）

只换入口、不改语义时，使用图里的 `h(Generic, useAttrs(), useSlots())` 格式：

```vue
<!-- PureSelect.vue：只做入口别名，不改变任何语义 -->
<template>
  <component :is="h(OptionSelect, useAttrs(), useSlots())" />
</template>

<script setup lang="ts">
import { h, useAttrs, useSlots } from 'vue'
import { OptionSelect } from '@ui-kit/components/OptionSelect'

defineOptions({ name: 'PureSelect', inheritAttrs: false })
</script>
```

说明：

- `useAttrs()` 已经排除了本组件通过 `defineProps` 声明的 props，所以这里只透传“本层不消费”的部分。
- `useSlots()` 原样交给通用组件，默认/具名/作用域插槽都不需要逐个写。
- `inheritAttrs: false` 防止 Vue 再把同一批 attrs 自动落到根节点，造成重复透传。
- 不要在包装层写 `<el-select>` / `<el-option>` 模板；那是通用组件的职责。

#### 3.3.2 带特化参数的包装（推荐写法）

需要把 `dictType` 翻译成 `options` 时，用 `mergeProps` 把“本层派生 props”与“剩余 attrs”合并：

```vue
<!-- DictSelect.vue：业务特化，只负责 dictType -> options，其余全部透传 -->
<template>
  <component
    :is="h(OptionSelect, mergeProps(useAttrs(), { options, variant: selectType }), useSlots())"
  />
</template>

<script setup lang="ts">
import { computed, h, mergeProps, useAttrs, useSlots } from 'vue'
import { OptionSelect } from '@ui-kit/components/OptionSelect'
import { getBoolDictOptions, getIntDictOptions, getStrDictOptions } from '@ui-kit/host'

defineOptions({ name: 'DictSelect', inheritAttrs: false })

const props = withDefaults(
  defineProps<{
    dictType: string
    valueType?: 'str' | 'int' | 'bool'
    selectType?: 'select' | 'radio' | 'checkbox'
    /** form-create 注入；本层消费掉，避免作为 DOM 属性落到根元素 */
    formCreateInject?: unknown
  }>(),
  { valueType: 'str', selectType: 'select' }
)

const options = computed(() => {
  switch (props.valueType) {
    case 'int':
      return getIntDictOptions(props.dictType)
    case 'bool':
      return getBoolDictOptions(props.dictType)
    default:
      return getStrDictOptions(props.dictType)
  }
})
</script>
```

要点：

- `mergeProps(useAttrs(), { options, variant })`：后者的 `options` / `variant` 覆盖同名 attrs，`class` / `style` 仍会合并，事件监听仍保留。
- `dictType`、`valueType`、`selectType`、`formCreateInject` 是本层消费的特化 props，不会进入 `useAttrs()`；其余 `v-model`、`@change`、`class`、`aria-*` 自动透传。
- 特化包装层可以 import 宿主的字典端口；通用组件 `OptionSelect` 不得 import 字典端口。
- 如果通用组件的 API 不够用，先扩展通用组件的通用 props，而不是在包装层复制一份模板。

#### 3.3.3 模板写法（等价，但必须透传全部 slots）

如果团队更偏好模板，可以使用下面的等价写法；关键是 `inheritAttrs: false` + 动态转发全部 slots：

```vue
<template>
  <OptionSelect v-bind="$attrs" :options="options">
    <template v-for="(_, name) in $slots" #[name]="slotProps">
      <slot :name="name" v-bind="slotProps ?? {}" />
    </template>
  </OptionSelect>
</template>

<script setup lang="ts">
defineOptions({ name: 'DictSelect', inheritAttrs: false })
</script>
```

禁止写成只转发 `default` 插槽、或为每个已知插槽手写一遍 `<template #xxx>`；新增插槽时会静默丢失。

### 3.4 反例（看到即拒绝）

```vue
<!-- 反例 1：通用层出现业务名 -->
<!-- studio/packages/common/ui-kit/frontend/components/DictSelect/. -->
```

```vue
<!-- 反例 2：通用组件暴露业务参数，换一个数据源就得改组件 -->
<script setup lang="ts">
defineProps<{ dictType: string; userId?: number }>()
</script>
```

```vue
<!-- 反例 3：包装层复制通用模板，两个地方各维护一份下拉 -->
<template>
  <el-select v-model="value">
    <el-option v-for="item in options" :key="item.value" :label="item.label" :value="item.value" />
  </el-select>
</template>
```

```vue
<!-- 反例 4：包装层只转发 default 插槽 -->
<GenericSelect v-bind="$attrs">
  <slot />
</GenericSelect>
```

```vue
<!-- 反例 5：用 mode/variant 表达宿主位置 -->
<GenericPanel mode="sidebar" />
<GenericPanel mode="fullscreen" />
```

## 4. 判定问题（评审时逐条问）

1. 把数据源从字典换成接口、静态数组、用户列表，组件代码需要改吗？需要改 → 不是通用组件。
2. 名字里是否出现业务域、页面名、宿主名或位置名？出现 → 降到特化层或改名。
3. 通用组件是否 import 了宿主字典 / 用户 / 租户 / 权限 store？import 了 → 不是通用组件。
4. 这个组件除了当前页面还有谁在用？只有本页 → 留在 feature `components/`。
5. 包装层是否复制了通用组件的模板、样式或交互？复制了 → 删掉复制，改为透传。
6. 包装层是否只转发 `default` 插槽，或漏掉 `class` / `style` / `aria-*` / `v-model`？漏了 → 改成 `useAttrs()` + `useSlots()` 全量透传。
7. `common` 与 `ui/` 是否各有一份同名实现？有 → 删除一份，保留 `studio/packages` 的唯一实现。

## 5. 存量迁移口径

当前 `studio/packages/common/ui-kit` 中的 `DictSelect`、`DictTag` 属于历史特化名，作为迁移债处理：

| 存量 | 目标通用组件 | 目标特化包装 | 迁移要求 |
|---|---|---|---|
| `DictSelect` | `OptionSelect` | `DictSelect`（system / biz / form-create 适配层） | 通用组件只接收 `options` / `variant`；`dictType` 翻译留在包装层 |
| `DictTag` | `TagList` / `EnumTag` | `DictTag`（system / biz） | 通用组件只接收 `items` / `separator` / `gutter`；字典匹配留在包装层 |
| `UserSelect` / `DeptSelect`（历史：宿主 `ui/src/plugins/formCreate/index.ts` 内联实例，该文件已不存在） | `EntitySelect` / `RemoteSelect` | 系统包内 `UserSelect` / `DeptSelect` 包装 | 若只在壳内使用可暂留；一旦被包复用，提升到 `system` 包装 |

迁移规则：

- `Descriptions` 目前通过宿主端口渲染 `DictTag`；迁移时改为接收通用标签渲染插槽或 `items`，字典匹配留在宿主/业务包装层，通用描述列表不再认识 `dictType`。
- 先补通用组件与包装层，再切换调用方；迁移期间只允许**一个实现**，不得复制第二份。
- 旧导出如必须保留，使用 `@deprecated` 兼容导出指向新实现，并注明删除条件；不得保留两套模板。
- 触碰上述组件的任何改动，必须在同一次提交里至少完成“通用组件 + 包装层”拆分，不能继续在 `DictSelect.vue` 里加通用逻辑。
- 迁移后同步更新 `ui-kit/README.md`、`ui-kit/frontend/components/form-create/index.ts` 和拥有该能力的插件入口，不在宿主组合根增加功能清单。

## 6. 提交前检查

```bash
# 1. 通用层是否出现业务名（命中即需解释或迁移）
rg -n "defineOptions\(\{\s*name:\s*['\"](Dict|User|Dept|Tenant|Role|Iot|Device|Product|Scada|Alarm|Report|Order)" \
  studio/packages/common

# 2. 通用组件是否暴露业务 props
rg -n "dictType|userId|deptId|tenantId|productId|deviceId" \
  studio/packages/common/ui-kit/frontend/components

# 3. 是否还有第二份实现 / 旧路径引用
rg -n "components/(DictSelect|DictTag)|from ['\"].*DictSelect|from ['\"].*DictTag" \
  ui studio/packages
```

人工验收：

- [ ] 通用组件名不含业务域、页面名、宿主名、位置名。
- [ ] 通用组件换一个数据源不需要改代码。
- [ ] 特化包装层没有复制通用模板。
- [ ] `class` / `style` / `id` / `aria-*` / `v-model` / 原生事件能透传到通用组件根节点。
- [ ] 默认、具名、作用域插槽全部可用。
- [ ] `inheritAttrs: false` 已声明，且没有重复透传。
- [ ] 只有一个真实调用方的组件没有被提前提升。
- [ ] `common` 没有反向依赖 `system` / `biz` / 宿主页面。
- [ ] 目标包 `typecheck` 与目标端构建通过；涉及页面行为时完成真实浏览器冒烟。
