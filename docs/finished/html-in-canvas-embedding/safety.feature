@html-in-canvas @security @embedding @owner-security @explored
Feature: iframe 与不可信内容在 HTML-in-Canvas 下的边界
  需求来源：用户会话（2026-11-10 起）「HTML 图元要跑脚本」与既有的不可信内容策略冲突。

  适用范围：canvas-kernel 的 HtmlLiveLayer.vue 承载方式、图元内容的信任分级。

  实测基线（Electron 46.0.0-alpha.9 / Chromium 159.0.8153.0，dpr=2）：
    - file:// 与 http://127.0.0.1:18787 两种 origin 结果完全一致。
    - 结论证据：/tmp/cuiprobe/{pc.html, c46.txt, h46.txt, p9.html, n46c.txt}。

  背景：现有实现为 `<iframe sandbox="allow-scripts" srcdoc=…>`，
  注释里写着「要真正跑脚本，只有独立浏览上下文这一条路」。
  在 HTML-in-Canvas 下这条前提只对「不可信内容」成立，对可信内容不再成立。

  Background:
    Given 构建期审查并注册的组件可信，作者 HTML 不因本产品编辑器产出就自动可信
    And 承载方式只有「直接 DOM」与「iframe + sandbox」两类
    Then 信任等级决定承载方式，承载方式决定能否被绘制

  Rule: 不透明源沙箱、srcdoc 与跨源 iframe 的捕获限制

    @security @acceptance
    Scenario: E1.1 sandbox 的 iframe 完全透明
      Given 一个同源 iframe 且带 `sandbox="allow-scripts"`
      When 用 `drawElementImage` 捕获其父容器
      Then 该 iframe 区域像素为全透明（0,0,0,0）
      And 去掉 sandbox 后同位置才有像素
      # 实测：/tmp/cuiprobe/p9.html 第 E 行、以及 /tmp/cuiprobe/c46.txt 的 d 行

    @security @acceptance
    Scenario: E1.2 srcdoc 即使不加 sandbox 也画不出来
      Given `srcdoc` 的 iframe，无 sandbox 属性
      When 捕获父容器
      Then 仍为全透明
      And 因此「把 srcdoc 换成 data: URL」同样无效（data: 也透明）
      # 实测：/tmp/cuiprobe/p9.html 的 A 行（srcdoc 无 sandbox）= 透明；
      # C 行（data: URL）= 透明

    @security @acceptance
    Scenario: E1.3 跨源内容一律不绘制
      Given 跨源 iframe 或跨源图片
      When 捕获
      Then 不绘制（这是浏览器的隐私保护，不是 bug）
      And 与上游文档一致：跨源 iframe 必须 CORS 才可能被捕获
      # 实测：/tmp/hic/sbx3（Electron 46，双端口 http 服务）跨源一律 0,0,0,0

    @contract
    Scenario: E1.4 同源 + allow-same-origin 才可用
      Given 内容确实需要 iframe 隔离
      And 内容与宿主同源
      Then 只有 `sandbox="allow-scripts allow-same-origin"` 能被绘制
      And 该组合基本等于「没有沙箱」（同源 + 可脚本 = 可访问父文档）
      And 不得把它当作安全隔离

  Rule: 作者 HTML 保持现有沙箱，未来迁移必须单独验收

    @contract @todo
    Scenario: E2.1 后续作者源码迁移须有明确的信任契约
      Given 已明确审查、权限与生命周期边界，而非仅由本产品编辑器产生
      When 切换到 drawable 承载
      Then 不再包 iframe，直接挂进 drawable 容器
      And 保留现有的 postMessage 语义（改为同上下文直接调用，或用事件总线）
      And 保留 `JSON.parse(JSON.stringify())` 那层深拷贝的等价约束（避免 Proxy/非克隆值）

    @security @todo
    Scenario: E2.2 不可信内容保留 iframe + 快照
      Given 内容来自外部导入
      When 渲染
      Then 继续使用 iframe + sandbox
      And 接受「不能被 drawable 实时捕获」这一事实，iframe 自身仍可实时运行
      And 必须有静态快照（现有 htmlSymbolSvgDocument 路径）作为显示兜底
      And 不得为了统一实现而放宽不可信内容的隔离

    @contract @todo
    Scenario: E2.3 渲染时探测而不是假设
      Given 同一份内容可能在两种承载下渲染
      When 初始化图层
      Then 必须先探测当前 iframe 形态能否被捕获（同源 + 无 sandbox / allow-same-origin）
      And 探测失败时自动退回快照，并给出可诊断日志（不得静默白屏）

  Rule: iframe 之外仍然存在的限制

    @contract
    Scenario: E3.1 一个元素只能进最近的祖先 canvas
      Given 元素同时位于两个嵌套的 drawable canvas 中
      When 用外层的 canvas 绘制它
      Then 抛 `InvalidStateError: The element can only be drawn into its nearest ancestor <canvas>.`
      And 因此「多层包裹」的架构需要先确定归属

    @contract
    Scenario: E3.2 不可见元素没有 paint record
      Given 元素 `display:none` 或 `visibility:hidden`
      When 捕获
      Then 抛 `No cached paint record for element.`
      And `opacity:0`、视口外、0×0 容器内的元素仍可绘制（不要过度规避）

    @contract
    Scenario: E3.3 嵌套 canvas 可以被捕获
      Given drawable 内部有一个普通 `<canvas>`（例如 Leafer 主画布）
      When 捕获父容器
      Then 该 canvas 的当前像素被画进去
      # 实测：/tmp/cuiprobe/p7.html —— 内层 canvas 的 #0ff 被正确捕获

  Rule: 交付门禁

    @security
    Scenario: E4.1 不得用「画进了 canvas」当作隔离
      Given 任何安全结论
      Then 必须说明脚本与主文档是否同权限
      And 实测已知：drawable 内脚本可读 localStorage 与 document.body，受父文档 CSP 约束
