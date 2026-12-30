---
name: ui-overlay-adapter-blender
description: Blender/BUI 皮肤适配层（@zjarlin/ui-overlay-adapter-blender）。包内实现 BUI 控件并把它们映射到 @zjarlin/ui-overlay 的 Ui* 契约；业务代码不得直接使用 Bui*。触发条件：改皮肤适配器、控件视觉实现，或排查 Blender 皮肤外观时。
---

# @zjarlin/ui-overlay-adapter-blender

BUI/Blender 风格 Web 控件层。上游 BUI（https://bui.preetham.top/）是原生桌面渲染器，不能直接跑在浏览器 DOM；本包保留其核心设计约束（Blender 紧凑尺寸、区域层级、蓝灰选择色、内凹输入、低圆角、高信息密度），用 Vue 3 实现。

## 何时用 / 何时不用

- 用：改控件的视觉实现（`frontend/components/Bui*.vue`）或本包的无头适配入口（`frontend/index.ts`）。
- 不用：写业务或页面模板。壳、工作台与插件里的控件一律从 `@zjarlin/ui-overlay` 取 `Ui*`（`UiButton`、`UiDialog`…），不直接引 `Bui*` 组件。

## 安装与注册

业务代码不使用本包；宿主用 `@zjarlin/ui-overlay` 的 `UiSkinPlugin` 装配本适配器：

```ts
import { UiSkinPlugin } from '@zjarlin/ui-overlay/ui-skin'
import { UiSkinRegistry } from '@zjarlin/ui-overlay/ui-skin'
import { registerBlenderSkin } from '@zjarlin/ui-overlay-adapter-blender'

const uiSkins = new UiSkinRegistry()
registerBlenderSkin(uiSkins)
uiSkins.activate('blender')
app.use(UiSkinPlugin, { registry: uiSkins })
```

- 本包控件由同包的 `frontend/index.ts` 映射给皮肤注册表；业务侧写 `import { UiButton, UiDialog } from '@zjarlin/ui-overlay'`。
- 本包不导出全局插件：没有 `BuiPlugin` 全局组件注册。`v-loading` 由 `UiSkinPlugin` 与皮肤 `Loading` 服务提供。
- 图标：图标组件在本包 `icons.ts`；无头页面用 `Icon` + `ep:xxx`（`@zjarlin/ui-icon/icon`）。
- 样式：`createBlenderSkin()` 默认在皮肤激活时挂载包内 CSS，切走时卸载；传入 CSS 文本可覆盖默认值。
- 皮肤注册：`import { registerBlenderSkin } from '@zjarlin/ui-overlay-adapter-blender'`，见下文。
- 包只声明 `@zjarlin/ui-icon`、`@zjarlin/ui-overlay` 与 `vue` 为 peer；源码直出，由宿主 Vite 构建。

## 边界约定（重要）

- 本包不导出 `ElButton`、`ElSelect` 等 Element Plus 兼容别名。
- `Bui*` 只供同包适配器内部使用；业务与宿主模板一律从 `@zjarlin/ui-overlay` 引入 `Ui*`。
- 不得再增加 `El* = Bui*` 一类的双轨别名。

## 组件清单（真实导出）

按钮/输入：`BuiButton BuiInput BuiInputNumber BuiSelect BuiOption BuiOptionGroup BuiSelectV2 BuiAutocomplete`
开关/选择：`BuiSwitch BuiCheckbox BuiCheckboxGroup BuiRadio BuiRadioGroup BuiRadioButton BuiColorPicker BuiSlider`
表单：`BuiForm BuiFormItem`
弹层：`BuiDialog BuiDrawer BuiTooltip BuiPopover BuiDropdown BuiDropdownMenu BuiDropdownItem BuiPopconfirm`
展示：`BuiTabs BuiTabPane BuiAlert BuiEmpty BuiIcon BuiTag BuiDivider BuiProgress BuiBacktop BuiImageViewer`
表格/导航：`BuiTable BuiTableColumn BuiPagination BuiTree BuiTreeNode BuiTreeSelect BuiCascader BuiDatePicker BuiSteps BuiStep`
布局：`BuiRow BuiCol BuiCard BuiCollapseTransition BuiScrollbar BuiSplitter BuiSplitterPanel BuiButtonGroup`

命令式 API：`BuiMessage`（`success/warning/error/info(text, duration?)`、`closeAll`）、`BuiMessageBox`（`confirm/alert/prompt(message, title?, options?)`，返回 `Promise<{ value, action }>`；取消 reject `'cancel'`）、`BuiNotification`。

`v-loading` 不在本包：由 `@zjarlin/ui-overlay` 的 `UiSkinPlugin` 注册（值可为 boolean / string / `{ text, background }`；读 `element-loading-text` / `element-loading-background` 属性），遮罩实现走皮肤 `Loading` 服务。

## 最小用法（业务侧用 Ui*，不是 Bui*）

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { UiButton, UiInput, UiSelect, UiOption, UiDialog } from '@zjarlin/ui-overlay'

const name = ref('')
const kind = ref('a')
const open = ref(false)
</script>

<template>
  <UiInput v-model="name" placeholder="名称" clearable />
  <UiSelect v-model="kind">
    <UiOption value="a" label="A" />
    <UiOption value="b" label="B" disabled />
  </UiSelect>
  <UiButton type="primary" @click="open = true">打开</UiButton>
  <UiDialog v-model="open" title="标题" width="520px" @closed="() => {}">
    内容
    <template #footer><UiButton type="primary" @click="open = false">确定</UiButton></template>
  </UiDialog>
</template>
```

## 各组件关键契约（写代码前按需查）

**BuiButton**
- props：`type`（`''|primary|success|warning|danger|info`）、`size`（`small|default|large`）、`text`、`link`、`plain`、`round`、`circle`、`loading`、`disabled`、`icon`（Component 或图标名字符串，如 `'ep:arrow-up'`，字符串会走 `BuiIconBase` 的名字解析）、`nativeType`。
- emits：`click(event)`。`loading` 时禁用并显示内置 loading 图标。

**BuiInput**
- `v-model`（string|number|null）；props：`type`（`textarea` 切换多行）、`rows`、`size`、`placeholder`、`disabled`、`readonly`、`maxlength`、`min`/`max`/`step`、`clearable`、`ariaLabel`、`ariaInvalid`、`prependText`、`appendText`。
- emits：`update:modelValue`、`input`、`change`、`focus`、`blur`、`clear`。expose：`focus`、`select`、`blur`、`input`。
- 插槽：`#prepend` / `#append` 渲染在 wrapper 内左右附加区（`prependText` / `appendText` 为纯文本快捷属性）；`type="textarea"` 不渲染附加区。外层仍只有一道边框。

**BuiInputNumber**
- `v-model`（number|null）；`min`/`max`/`step`/`precision`/`controls`（默认 true）/`controlsPosition`/`size`/`disabled`/`placeholder`。
- emits：`update:modelValue`、`change`、`focus`、`blur`、`keyup`。输入时 clamp 到 min/max 并保留 precision。

**BuiSelect / BuiOption / BuiOptionGroup**
- `BuiSelect`：`v-model`；`multiple`、`filterable`、`clearable`、`collapseTags`、`collapseTagsTooltip`、`disabled`、`placeholder`、`size`、`loading`、`loadingText`、`noMatchText`、`noDataText`、`remote`、`ariaLabel`。
- emits：`update:modelValue`、`change`、`remove-tag`、`clear`、`visibleChange`。
- `BuiOption`：`value`、`label`、`disabled`；`label` 缺省取 slot 文本。选项必须作为 `BuiSelect` 子节点渲染（注册到 inject 上下文）。
- `BuiOptionGroup`：`label`、`disabled`。
- **不要用 `options` prop 传数组给 `BuiSelect`**；要数组式用 `BuiSelectV2`（`options: [{label,value,disabled}]`）。

**BuiSwitch**：`v-model`（boolean）；`disabled`、`size`（small|default）、`activeValue`、`inactiveValue`；emits `update:modelValue`、`change`。
**BuiCheckbox**：`v-model`、`value`、`disabled`、`label`（或 slot）。
**BuiCheckboxGroup**：`v-model`（`unknown[]`）；slot 提供 `toggle(value, checked)` 与 `values`（**不是**自动渲染 checkbox，需在 slot 内绑定）。
**BuiRadioGroup / BuiRadio / BuiRadioButton**：`BuiRadioGroup` 提供 inject 上下文并 `v-model`；`BuiRadio`/`BuiRadioButton` 用 `value` 和 `label`。
**BuiColorPicker**：`v-model`（`#rrggbb`）、`disabled`、`showAlpha`（当前只支持 hex color input）。
**BuiSlider**：`v-model`（number）、`min`、`max`、`step`、`disabled`、`showTooltip`。
-**BuiForm / BuiFormItem**：`BuiForm` props `model/rules/inline/labelPosition/labelWidth/size`，emit `submit`；`BuiFormItem` props `label/error/required/prop/labelWidth`；插槽 `#label` 覆盖标签文字，`#help` 在标签后渲染问号（缺省 `QuestionFilled`，外部套 `UiTooltip content=...` 或把 `<UiTooltip>` 放进 `#help`）。表单校验未内置 `validate` 逻辑（`FormInstance` 类型仅声明），需自行控制 `error`。

**BuiDialog**
- `v-model`（boolean）；`title`、`width`（默认 `520px`，number 按 px）、`top`、`appendTo`/`appendToBody`、`closeOnClickModal`、`closeOnPressEscape`、`showClose`、`lockScroll`、`destroyOnClose`、`fullscreen`。
- emits：`update:modelValue`、`open`、`opened`、`close`、`closed`。内容 `Teleport` 到 body；`#footer` 插槽存在时才渲染 footer。

**BuiDrawer**
- `v-model`；`title`、`size`（默认 `420px`）、`direction`（当前样式固定 width，用于侧边）、`appendTo`/`appendToBody`、`closeOnPressEscape`、`showClose`。emits `update:modelValue/close/closed`。

**BuiTabs / BuiTabPane**
- `BuiTabs`：`v-model`（name）、`type`、`tabPosition`、`stretch`；emits `update:modelValue`、`tab-change`、`tab-click`。
- `BuiTabPane`：`name`、`label`、`disabled`、`lazy`。**非激活 pane 不渲染**（`v-if`），依赖挂载副作用的初始化要放到激活后或用外层状态。

**BuiTable / BuiTableColumn**
- `BuiTable`：`data`、`size`、`stripe`、`maxHeight`、`height`、`highlightCurrentRow`、`rowClassName`、`rowStyle`、`rowKey`（string|fn）、`treeProps`、`defaultSort`。emits：`row-click`、`selection-change`、`sort-change`、`current-change`。
- `BuiTableColumn`：`prop`、`label`、`type`（`selection|expand|index`）、`width`、`minWidth`、`align`、`headerAlign`、`fixed`、`sortable`、`index`（number|fn）、`showOverflowTooltip`、`className`；默认 slot 作用域 `{ row, $index }`。列必须在 `BuiTable` 内声明。

**BuiPagination**：`currentPage`、`pageSize`、`total`、`pageSizes`、`layout`、`background`、`small`；emits `update:current-page`、`current-change`、`size-change`。**pageSize 无 UI 选择器**（`size-change` 需外部触发）。

**BuiTree / BuiTreeNode / BuiTreeSelect**
- `BuiTree`：`data`、`nodeKey`（默认 `id`）、`props`（默认 `{label:'label',children:'children'}`）、`defaultExpandAll`、`currentKey`/`currentNodeKey`、`highlightCurrent`、`expandOnClickNode`；emits `node-click`、`current-change`。**无勾选/多选**。
- `BuiTreeSelect`：`v-model`、`data`、`props`、`disabled`、`filterable`、`checkStrictly`、`clearable`、`defaultExpandAll`、`renderAfterExpand`、`placeholder`、`ariaLabel`；emits `update:modelValue`、`change`。节点字段可由 `props: { value, label, children, disabled }` 重映射。弹层 Teleport 到 body、fixed 定位，按触发框定位并夹边；筛选时整棵命中树摊开，支持清空与 Esc/外部点击/滚动收起。

**BuiCascader**：`v-model`、`options`、`props`（`{value,label,children,disabled,leaf,emitPath,checkStrictly,expandTrigger}`）、`placeholder`、`disabled`、`clearable`、`filterable`、`separator`、`showAllLevels`、`ariaLabel`、`popperClass`；值为路径数组（默认 `emitPath !== false`，为 false 时只回传末级值）；默认插槽 `{ data }` 供调用方自定义选项内容。弹层 Teleport 到 body、fixed 定位，按层级逐列展开，`checkStrictly` 允许选中任意层级，`expandTrigger` 支持 `click`/`hover`，支持 Esc 关闭与外部点击收起。
**BuiDatePicker**：`v-model`、`type`（`date|datetime|daterange|datetimerange`）、`valueFormat`、`placeholder`、`start/endPlaceholder`、`rangeSeparator`、`disabled`、`clearable`、`size`、`ariaLabel`；通过原生 `input[type=date|datetime-local]` 实现，输出字符串（range 为 `[start,end]` 或 null）。
**BuiSteps / BuiStep**：仅视觉展示；`active`、`finishStatus`、`processStatus`、`direction`；`BuiStep` `title`、`description`、`status`、`icon`。
**BuiRow / BuiCol**：`BuiRow` `gutter`（px gap）、`justify`、`align`；`BuiCol` `span`（1-24，默认 24）、`offset`。
**BuiAlert**：`title`、`description`、`type`（success/warning/error/info）、`closable`、`showIcon`；emit `close`。
**BuiTag**：`type`、`size`（small|default）。
**BuiTooltip**：`content`、`placement`、`disabled`（纯 CSS hover/focus 实现）；默认插槽是触发器，`#content` 插槽可为富文本（无 `#reference` 插槽）。
**BuiPopover**：`content`、`placement`、`trigger`（`click|hover`）、`width`、`visible`；支持 `#reference`、`#content` 插槽。
**BuiDropdown / BuiDropdownMenu / BuiDropdownItem**
- `BuiDropdown`：`trigger`（默认 `hover`）、`disabled`、`splitButton`、`type`、`maxHeight`；emits `command`、`visibleChange`。菜单 Teleport 到 body + position fixed。
- `BuiDropdownItem`：`command`、`disabled`、`divided`、`icon`；点击触发 `command` 事件。
**BuiPopconfirm**：`title`、`confirmButtonText`、`cancelButtonText`、`width`、`placement`、`disabled`；emits `confirm`、`cancel`。
**BuiIcon**：`name` / `icon`（内置名如 `search`、`plus`、`delete`，也接受 `ep:arrow-up` 这类 iconify 全名，解析不到回落 `plus`）、`size`、`color`；或默认 slot 自定义 icon。
**兼容组件（`compat.ts`）**：`BuiCard`（`#header/#default/#footer`）、`BuiProgress`（`percentage/status/textInside/strokeWidth/showText`）、`BuiBacktop`、`BuiImageViewer`、`BuiButtonGroup`、`BuiScrollbar`、`BuiSplitter`、`BuiSplitterPanel`、`BuiCollapseTransition`（透传 div，无动效逻辑）。

## 命令式 API 用法

```ts
import { message, messageBox } from '@zjarlin/ui-overlay-adapter-blender/message'

message.success('已保存')
try {
  const { value } = await messageBox.prompt('名称', '新建', { inputValue: '', inputValidator: (v) => v.trim() ? true : '不能为空' })
} catch (action) {
  // action === 'cancel' | 'close'
}
```

- `BuiMessage` 的 `success/warning/error/info(text, duration = 2400)` 直接往 `document.body` 挂 DOM。
- `BuiMessageBox.confirm/alert/prompt(message, title?, options?)`：`confirm`/`alert` resolve `{ value, action }`，取消 reject；`prompt` 额外支持 `inputValue/inputPlaceholder/inputPattern/inputErrorMessage/inputValidator`。
- `BuiNotification` 与消息同实现（`success({title,message})` 拼成 `title：message`），无独立队列。

## 主题与样式

- 样式入口 `frontend/styles.css`，**仅依赖 DOM，不依赖第三方 UI 库**。
- 变量：`--bui-bg/panel/region/widget/text/icon/muted/faint/border/accent/...`、`--bui-radius`、`--bui-control-h`（26px）、`--bui-control-h-sm`（23px）、`--bui-font`。
- 默认深色；`:root` 是深色主题，`html.light` 或 `.light` 切浅色。
- 类名：`.bui-*` 为主，同时写 `.el-*` 兼容类。新代码不要依赖 `.el-*` 类做自定义样式，优先 `--bui-*` 变量。

## 皮肤接入（无头宿主）

```ts
import { createBlenderSkin, registerBlenderSkin } from '@zjarlin/ui-overlay-adapter-blender'

const skin = createBlenderSkin() // 提供 UiSkin 组件映射，并在皮肤激活期间挂载包内样式
registerBlenderSkin(registry)   // 注册到 @zjarlin/ui-overlay/ui-skin 的 UiSkinRegistry
```

- 皮肤把 `Ui*` 契约映射到 `Bui*` 实现（`Button`、`Dialog`、`Drawer`、… + `Loading` 服务）；**不注册全局 `El*`/`Bui*` 别名**。
- 样式在皮肤被选中时挂载、切走时卸载，避免不同视觉库的全局规则同时生效。
- 宿主用 `UiSkinPlugin` 即可；无需额外静态引入 CSS。

## 已知限制（写代码时避开）

- `BuiSelect` 选项必须通过 `BuiOption` 子节点；数组数据用 `BuiSelectV2`。
- `BuiForm` 不含校验引擎；`FormInstance` 仅是类型声明。
- `BuiFormItem` 缺省标签只渲染 `label` 文本，`#label` 插槽可覆盖文字；`#help` 放 `<UiTooltip content="..."/>` 即渲染 `QuestionFilled` 问号并直接用该 `content` 作提示（`help` 只取文本/`content` 属性，插槽里放纯图标不渲染）。`required` 在标签前加星号；`tag` + `tagType`（`required`/`optional`）在标签后补「必填/选填」尾缀，`showTag=false` 可隐藏；空字符串标签不会显示尾缀。
- `BuiTooltip` 不认 `#reference`：`<UiTooltip><template #reference>…` 的触发器不会渲染，要让提示挂在自定义触发器上只能把触发器写成 `UiIconButton content=...`（字符串提示）或 `UiTooltip` 默认插槽。
- `BuiPopover` 只在 `trigger === 'click'` 时开合，`hover` 分支不生效。
- `BuiTabs` 非激活 pane 不渲染；需要保留状态请在外部持有。
- `BuiDatePicker` 基于原生 input，日期格式与 UX 有限；复杂日历场景自行封装。
- `BuiTree` 无多选；`BuiPagination` 无 pageSize 选择器。
- `BuiPopover`/`BuiDropdown` 的 `visible` 是受控展示入口，但 `BuiPopover` 内部关闭状态不监听外部 `visible` 变化。
- 兼容组件 `BuiCollapseTransition`/`BuiScrollbar`/`BuiSplitter*` 只是透传容器，无对应动效/滚动/拖拽逻辑。
- 图标集在 `frontend/icons.ts` 的 `paths` 与 `aliases` 中，新增图标需同时加 path 与导出（或 alias）。

## 验证

```bash
cd studio
bun run --cwd packages/common/components/ui-overlay-adapter-blender typecheck
```
（宿主 `std-studio` 构建与端到端皮肤切换还会覆盖真实装配链路。）
