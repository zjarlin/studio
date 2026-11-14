@scada-ui @owner-canvas @planned
Feature: SCADA UI 按可达性模块边界拆分
  本规格只记录规划。当前包仍是一个整体，不得把目录调整宣称为拆分完成。

  Rule: 先建立稳定核心
    Scenario: S1.1 纯场景核心不依赖 UI
      Given scada-core 提取完成
      When 扫描其静态依赖
      Then 不出现 Vue 组件、Element Plus、HTTP、路由或系统页面包
      And 不 import project-assets 的 data-binding 或 fbd 的编辑器模型
      And 纯模型测试可以脱离应用壳执行
      # 尚未实现。

    Scenario: S1.2 图元作者与画面编辑分界
      Given symbol authoring 与 drawing workspace 已分 slice
      When 检查跨 slice import
      Then 只允许经过双方 public.ts
      And 图元作者不持有画面工程路由或发布状态
      # 尚未实现。

  Rule: 运行态与编辑态分离
    Scenario: S2.1 发布页面不装载编辑命令
      Given published-runtime 已独立
      When 加载运行链接
      Then 请求取数、全屏与发布资源校验可用
      And 编辑命令、草稿保存和管理菜单未进入运行入口
      # 尚未实现；需浏览器与真实接口证据。

    Scenario: S2.2 发布页不穿透编辑资源
      Given published-runtime 已独立
      When 检查 published-pages 的静态依赖
      Then 不出现 workspace 编辑入口或 project-assets 编辑器组件
      And 只通过运行态 view/resource contract 读取已发布内容
      # 尚未实现。

  Rule: 叶模块单向依赖
    Scenario: S3.1 FBD/CAD/3D 不反向依赖工作台
      Given leaf modules 已隔离
      When 重建 CodeQL import 图
      Then 三个模块均不出现指向 drawing-workspace 的边
      And 只通过 scene/catalog/runtime facade 与各自 contract 取能力
      And 无未登记 import cycle
      # 尚未实现。

    Scenario: S3.2 3D bridge 不反向进入业务页面
      Given three-bridge 只保留转换与呈现职责
      When 扫描其源码与测试依赖
      Then 不出现指向 views/scada/text-to-3d 的 import
      And 工业 DSL 由 3D 自有纯模型或注入 contract 提供
      # 尚未实现。

  Rule: 每阶段可回滚
    Scenario: S4.1 分阶段留证据
      Given 任一阶段准备合并
      When 执行聚焦单测、类型检查和受影响浏览器用例
      Then 结果记录在 182 TeamCity
      And 失败时保留原包作为回滚边界
      # 尚未实现。

  静态验收命令（仓库根）：
  ```bash
  node docs/tools/check-feature-docs.mjs
  node studio/scripts/feature-package-check/cli.mjs
  node studio/scripts/page-symbols/verify-input-contract.mjs /Users/zjarlin/projects/water-treatment
  git -C studio diff --check
  ```
