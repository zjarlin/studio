@html-in-canvas @performance @canvas @owner-canvas @explored
Feature: DOM 图元混绘的绘制预算
  需求来源：用户会话（2026-11-10 起）对「画布上大量 DOM 图元」的可行性疑问。

  适用范围：render.after 的每帧绘制策略、是否需要脏区裁剪。

  实测基线（Chrome 157，dpr=2，1600×1000 画布）：
    - 纯绘制：200 个 120fps；500 个 52.5fps；1000 个 31.7fps。
    - 混绘（Leafer 200 Rect 动画 + N 个纯色 DOM 图元）：
      20/50/100/200/400/600/800 全部 120fps；800 个时 96000 draw / 2s = 48000 draws/s。
    - 实验目录：/tmp/hic/mix、/tmp/hic/lfr。

  Background:
    Given 每帧都要在 Leafer 重绘之后画一遍 DOM 图元
    Then 成本主要由「单个元素的视觉复杂度」决定，而不是元素数量
    And 结论必须带 dpr、画布尺寸、元素视觉复杂度三个前提

  Rule: 先别优化，先把前提记清楚

    @performance @acceptance
    Scenario: P1.1 数量不是第一瓶颈
      Given 纯色、无圆角、无阴影的 DOM 图元
      When 数量从 200 增到 800 且同时有 Leafer 动画
      Then 帧率维持 120fps
      And 因此「元素多就慢」的判断不成立，需先测

    @contract
    Scenario: P1.2 复杂视觉才是瓶颈
      Given 元素带 box-shadow / 渐变 / 圆角裁切
      When 数量上百
      Then 帧率显著下降
      And 优化顺序应先降低单元素光栅成本（简化视觉），再做脏区

    @contract
    Scenario: P1.3 不得把整页包进 drawable
      Given 采用「外壳包裹整页」的形态
      Then 整页（含所有 canvas、所有组件）都进入每帧光栅化范围
      And 必须先按本 feature 的方法量过才允许使用

  Rule: 脏区裁剪是可选项，不是默认项

    @performance @todo
    Scenario: P2.1 脏区只在实测触发时引入
      Given 当前混绘在 800 元素下仍是 120fps
      When 提出做脏区裁剪
      Then 必须先给出一条「当前卡顿」的实测数据
      And 无数据不得引入脏区，因为它会带来正确性风险（漏画、残影）

    @performance @todo
    Scenario: P2.2 若引入脏区，必须覆盖退化路径
      Given 已实现脏区
      Then 必须覆盖：滚动、缩放、图元增删、z 序变化、外部样式变化
      And 必须提供「关闭脏区」的开关用于对照

  Rule: 内存与回读

    @contract
    Scenario: P3.1 回读是可用但昂贵的旁路
      Given 需要导出或做逐像素断言
      Then `toDataURL()` / `getImageData()` / `drawImage(canvas)` 均可用
      And 缩放后会重新光栅化（实测 URL 长度 12730 → 16018）
      And 回读不得进入每帧热路径

  Rule: 交付门禁

    @performance
    Scenario: 性能结论必须可复现
      Given 任一帧率数字
      Then 必须写明：设备、dpr、画布尺寸、元素数量与视觉复杂度、是否同时跑 Leafer 动画
      And 必须给出可重跑的实验入口
