# Column Browser Agent 使用指南

## 职责边界

`@zjarlin/column-browser` 只负责 Finder 式分栏浏览：把树元数据按选中路径渲染为多栏、处理键盘漫游与选中事件。它不加载数据、不判断权限、不决定打开详情，也不携带业务字段语义。

## 真实入口

- 组件与类型：`@zjarlin/column-browser`。
- 纯逻辑：`@zjarlin/column-browser/frontend/columns.mjs`，类型见同目录 `columns.d.mts`。
- 组件源码：`frontend/ColumnBrowser.vue`。

宿主负责传入已翻译的 `ColumnNode[]`，业务图标、角标、新建按钮与详情通过插槽和事件接入。空目录要继续展开时显式传 `expandable: true`。

## 最小验证

```bash
node --test studio/packages/common/column-browser/frontend/columns.test.mjs
```

组件渲染与键盘行为需在宿主真实浏览器构建中验收。
