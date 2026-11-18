# Icon Rail Agent 使用指南

## 职责边界

`@zjarlin/icon-rail` 只负责根级导航导轨：渲染一列可访问的等宽按钮、维护当前选中态与键盘焦点。它不读取图标库、不加载路由、不判断权限；图标通过 `#icon` 插槽提供，`data` 原样回传。

## 真实入口

- 组件与类型：`@zjarlin/icon-rail`。
- 组件源码：`frontend/IconRail.vue`，条目类型：`frontend/types.ts`。

## 最小验证

该包没有 DOM 单测；随宿主执行真实浏览器构建与键盘交互验收。
