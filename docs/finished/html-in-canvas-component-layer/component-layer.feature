@html-in-canvas @component-layer @owner-canvas @done
Feature: 构建期 Vue 组件的独立 HTML-in-Canvas 叠层
  基线、命令与边界见 README.md；原始结果见 evidence/chrome-157-dpr-matrix.json。
  本文件为契约，实际浏览器断言由消费仓库 ui/scripts/verify-html-in-canvas.mjs 执行。

  Background:
    Given 宿主构建并注册真实 Vue 组件
    And ComponentLayer 与 Leafer 主画布是独立叠层
    And 使用 Chrome for Testing 157.0.8103.78 headed/Xvfb

  @acceptance
  Scenario Outline: C1 DPR 与变换后的像素和命中一致
    Given DPR 为 <dpr>
    When viewport 缩放到 1.25 并平移，节点旋转 30 度
    Then 指定 bbox 的像素覆盖率通过检查
    And 真实按钮可点击，AABB 内实际形状外的点不命中该组件
    And 错误颜色和偏移 bbox 的负样本不能通过

    Examples:
      | dpr |
      | 1   |
      | 1.5 |
      | 2   |

  @acceptance
  Scenario: C2 Vue 状态和事件归属
    When 真实输入文本、点击按钮、改变 data 和节点重叠顺序
    Then Vue 状态和请求 payload 正确且实例不变
    And 像素顺序与点击对象一致，组件点击不泄漏到 Leafer
    And 背景点击到达 Leafer，设计态可选择和拖拽且不触发组件按钮

  @acceptance
  Scenario: C3 连续绘制呈现 CSS opacity 动画
    Given continuous 已开启且色块运行 CSS opacity 动画
    When 连续采样色块 bbox
    Then 黄色、绿色、黄色的区域覆盖率依次通过
    And Leafer 自身持续重绘不擦掉叠层像素

  @acceptance
  Scenario: C4 回退保留同一实例
    When 强制 renderer=dom 或 drawElementImage 抛错
    Then 普通 DOM 可显示、输入和点击，实例与输入值保持
    And 绘制失败时焦点和选区保持
    And 缺失几何 API 时直接走 DOM，paint 次数为 0

  @acceptance
  Scenario: C5 尺寸与生命周期
    When 改尺寸、KeepAlive 停用再恢复、删除节点并销毁图层
    Then backing size 随尺寸更新，停用后 paint 停止，恢复后继续
    And 删除与销毁后组件卸载、定时器停止、canvas 断开且 paint 不再增长
