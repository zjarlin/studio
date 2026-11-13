@canvas-ui @frontend @owner-frontend @decision-no-adoption
Feature: 单个 Ripple Vue 组件的采纳门禁
  2026-11-13 当前组合验收拒绝采纳；源码、许可证摘要与原始证据见 README.md。

  Background:
    Given 上游 Ripple Vue 源码仅放在构建机临时目录且摘要固定
    And 验收使用真实 ComponentLayer 和 Chrome 157.0.8103.78
    And 不修改内核、业务 UI、依赖或锁文件

  Rule: 可见性与交互必须同时通过

    Scenario: U1.1 原生黑块不得被交互成功掩盖
      Given 自动选择 native 且候选高度为 200px
      When 对候选 bbox 采样并执行真实点击和输入
      Then 点击与输入更新但绿色覆盖率为 0
      And 原生截图为纯黑块，验收命令退出 1
      And 当前产品不采纳该组件

    Scenario: U1.2 能力缺失时真 DOM 仍可用
      Given 启动前删除绘制与几何接口并禁用 GPU
      When 同一候选进入 unsupported 分支
      Then 绿色 bbox 覆盖率为 1
      And 真实按钮点击与文本输入均通过
      And 不把此结果当作原生分支通过

    Scenario: U1.3 负样本与卸载可复核
      Given 同一截图区域改用错误颜色判断
      Then 负样本必须失败
      When 点击卸载按钮
      Then 组件与画布数量为 0 且保留卸载截图

  Rule: 固定来源和许可证边界

    Scenario: U2.1 不复制受限制组件到公共包
      Given 上游为 MIT 加 Commons Clause
      Then 保留原始许可与来源摘要
      And 不向 common 或独立包复制并分发组件
      And 候选摘要漂移时验收脚本拒绝加载

  验收入口：
  ```bash
  node scripts/verify-canvas-ui-adoption.mjs
  ```
  命令在 README 指定的 182 隔离浏览器容器内执行；当前退出 1 是真实拒绝采纳证据。
