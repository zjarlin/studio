# 产品与设备（功能切片）

一个功能一个切片：页面、分类维护、详情/表单工作台与纯函数都在这里，
接口和模型统一定义在包根 `shared/`，
对外只暴露 `public.ts`。

```
views/iot/assets/
  index.vue            页面锚点（v-meta：parentName + parent '/iot' + name + path '/iot/device' + v-meta:id）
  public.ts            公开入口：其他切片/宿主只能从这里取
  DeviceWorkspace.vue  左产品树 + 右设备列表的编排容器
  product/             产品详情 + 表单
  device/              设备详情 + 表单
  category/            分类维护抽屉（产品/设备同一份实现）+ 数据源描述
  asset-tree.mjs       资产树纯函数（可单测）
```

## 边界

- 其他切片要打开分类维护或详情工作台，只能 `import ... from '@iot-device/views/iot/assets/public'`；
  不得直接引 `category/CategoryManager.vue` 等内部文件（门禁 `--feature-packages` 会报）。
- 组件库属于「装配」切片，但本切片**不 import 它**：`DeviceWorkspace.vue` 渲染的是
  `useWorkspaceTools()` 拿到的工具栏贡献项，装配包装上才有那个按钮、卸掉就消失。
  详情页签同理走 `useWorkspacePanel(key)`（读容器里的 `WorkspacePanelContribution`；
  每个页签一个**顶层** const，别收进普通对象 ——
  `<script setup>` 不解包嵌套 ref，`v-if` 会恒真）。
- 分类筛选级联器的唯一实现在 `@ui-kit/components/tree-cascader`（组态筛选栏图元与生成页共用）：
  不要在本切片再写一份 `CategoryCascader`，否则「点名字＝选中、点箭头＝展开」这类交互修一处漏一处。
- 旧的 `views/IotDevice`、`views/IotProduct`、`views/IotAgreement` 转发页已随 `30ec98d2` 删除；
  后端菜单 component 已统一改写为 `iot/assets/index`（迁移 `V20261106_190000`），不存在第二份实现。
