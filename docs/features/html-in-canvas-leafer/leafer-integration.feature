@html-in-canvas @leafer @canvas @owner-canvas @explored
Feature: DOM 图层与 Leafer 主画布的合成
  需求来源：用户会话（2026-11-10 起）「leaferjs 能承载 HTML 图元吗、事件/动画/脚本能不能用」。

  适用范围：canvas-kernel 的 render 生命周期与图层叠放。不改 Leafer 源码。

  实测基线（Chrome 157 dpr=2；Electron 46）：
    - `app.on('render.after')` 61 帧 → 61 次 draw，像素稳定不被擦（/tmp/hic/lfr）。
    - 直接 rAF 绘制会被 Leafer 下一帧覆盖。
    - `new App({view})` 会复用传入 canvas，`canvas.width = dpr × cssWidth`。

  Background:
    Given Leafer 拥有主画布并在每帧重绘
    And DOM 图元由 `drawElementImage` 画进同一张 canvas
    And 所有绘制都必须发生在 Leafer 完成本帧之后

  Rule: 挂载点是 render.after，没有第二个答案

    @contract @acceptance
    Scenario: L1.1 只在 render.after 绘制
      Given 已注册的 DOM 图层
      When Leafer 完成一帧
      Then 在 `render.after` 事件里执行 `drawElementImage`
      And 不得在 rAF、`render`、`render.before` 里绘制
      # 实测：/tmp/hic/lfr 用 render.after，61 帧 61 次 draw，像素不被擦；
      # 反例见同目录 direct-rAF 变体，Leafer 下一帧直接覆盖

    @contract
    Scenario: L1.2 事件名以源码为准
      Given Leafer 2.3.1
      Then 可用事件为 render.request/start/before/render/after/again/end/next/child_start/child_end
      And 必须以 `@leafer/event` 的 RenderEvent.ts 为准，不凭记忆拼名字

    @contract @acceptance
    Scenario: L1.3 坐标系换算必须用实际像素比
      Given view 的 CSS 尺寸是 w×h
      When Leafer 初始化后 canvas.width !== w
      Then 用 `k = canvas.width / getBoundingClientRect().width` 作为缩放因子
      And 绘制坐标为 `x * k, y * k`
      And 不得硬编码 1 或 2
      # 实测：800×500 css → 1600×1000 intrinsic，k=2（dpr=2）

    @contract
    Scenario: L1.4 绘制顺序决定 z 序
      Given 多个 DOM 图元与 Leafer 图元混排
      When 决定谁在上
      Then 以绘制调用的先后为唯一依据（后画在上）
      And 不得依赖 DOM 树顺序
      # 实测：/tmp/hic/zord 与 DOM 顺序相反的绘制顺序，视觉 z 序跟随绘制顺序

  Rule: 三种接入形态，先选侵入度最低的

    @contract @todo
    Scenario: L2.1 形态 A：独立叠加层
      Given 不希望改动 Leafer 主画布
      When 接入 DOM 图元
      Then 新建独立的 `content="drawable"` canvas，`pointer-events:none`
      And 其内部可交互元素单独设 `pointer-events:auto`
      And 用画布 viewport 同步其 CSS transform
      # 实测：/tmp/hic/ov 多 overlay canvas，z 序由 DOM 层叠决定，命中各归各的

    @contract @todo
    Scenario: L2.2 形态 B：主画布内嵌 drawable
      Given DOM 图元需要与画布一起缩放/旋转
      When 把 DOM 层放进 Leafer 的 view canvas
      Then 必须实现指针事件仲裁（见 hit-testing.feature H2.x）
      And 必须验证 Leafer 自身的 editor 拖拽仍然可用

    @contract @todo
    Scenario: L2.3 形态 C：外壳包裹需要单独评估
      Given 采用 `<Wrapper><整个页面/></Wrapper>` 的包法
      When 被包内容包含 Leafer canvas
      Then 必须先验证「内层 canvas 每帧重绘能触发外层 paint」
      And 必须实测包含 canvas 时的帧率与像素正确性
      And 未验证前不得用于生产页面
      # 实测：/tmp/cuiprobe/pf.html —— 内层 canvas 每帧重绘会触发外层 paint
      # （paints 与 gfFrames 同步增长），且 Leafer 画面被正确捕获（/tmp/cuilive/over.png）。
      # 但复杂度与帧率代价未评估

  Rule: 变换的边界

    @security @contract
    Scenario: L3.1 不得用 CSS transform 模拟画布变换
      Given DOM 图元需要跟随画布缩放
      When 选择实现方式
      Then 只能改绘制坐标
      And 不得给 DOM 图元加 `transform: scale()`
      And 不得依赖 `transform` 触发重绘（它根本不触发）
      # 实测：transform 被忽略（像素 bbox 不动），但 getBoundingClientRect 会应用它
      # → 视觉与命中区分离（/tmp/hic/tf3）

    @contract
    Scenario: L3.2 transform/opacity 动画不会自动重绘
      Given DOM 图元用 @keyframes 改 transform 或 opacity
      When 期待自动刷新像素
      Then 不会发生（0 次 paint）
      And 必须自己按帧驱动 `drawElementImage`
      # 实测矩阵：background 72 次、width/height 73 次、transform 0 次、opacity 0 次（600ms 内）

  Rule: 交付门禁

    @acceptance
    Scenario: 不得只验证「画出来了」
      Given 任一形态标记为可用
      Then 必须同时验证：像素正确、z 序正确、命中正确、缩放后仍正确
      And 必须记录 dpr 与 viewport 缩放值
