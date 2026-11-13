@html-in-canvas @hittest @canvas @owner-canvas @explored
Feature: DOM 图元的命中测试与指针事件仲裁
  需求来源：用户会话（2026-11-10 起）「点击事件是用 leafer 的吗、会不会抢事件」。

  适用范围：画布层的指针事件路由、Leafer editor 的选中/拖拽、DOM 内的表单控件。

  当前独立叠层的真实输入、旋转缩放、重叠及编辑态证据已归档到
  ../../finished/html-in-canvas-component-layer/，Chrome for Testing 157.0.8103.78，DPR 1/1.5/2。

  历史共享主画布实测基线（Electron 46 / Chromium 159，dpr=2，真鼠标事件经 CDP 注入）：
    - 重叠区未仲裁时一次点击产生 6 个事件：dom:pointerdown, leafer:rect:down,
      leafer:tree:down, leafer:rect:click, dom:click, canvas:click。
    - window capture 拦下后，Leafer 完全不触发（GUARD:stopped × 3）。
    - canvas 设 pointer-events:none 后，Leafer 收不到任何事件。
    - 实验目录：/tmp/cuiprobe/{p4,pb,pd,pe}.html、/tmp/hic/z157、/tmp/hic/sh。

  Background:
    Given DOM 图元与 Leafer 图元在同一张画布区域重叠
    And 形态 A 是兄弟 canvas，形态 B 是 DOM 位于 Leafer 主 canvas 内
    Then 必须按实际拓扑验证事件归属，不能把共享画布的双份派发套用到独立叠层

  Rule: 命中区跟随绘制坐标，这是可用性基线

    @contract @acceptance
    Scenario: H1.1 几何必须跟随 drawElementImage 的偏移
      Given 用 `drawElementImage(el, 60, 40)` 把元素画到偏移位置
      When 查询 `getBoundingClientRect()` 与 `elementFromPoint()`
      Then 二者都必须反映偏移后的位置
      And 若 rect 与命中仍停在布局位置，该版本不得用于交互式 DOM 图元
      # 实测对比：
      #   Electron 45.3.0+flag / 46：rect=80,50；elementFromPoint(130,75)=btn ✅
      #   Electron 44.4.5+flag：rect=20,10（未跟随）；elementFromPoint(130,75)=content ❌
      #   证据：/tmp/cuiprobe/b44.txt 与 b46.txt

    @contract
    Scenario: H1.2 命中形状是旋转/缩放后的形状
      Given 一个被旋转的元素
      When 在其 AABB 内但在形状外的点做命中
      Then 不得命中该 DOM 元素
      And 当前叠层背景穿透给 Leafer
      # 实测：Chrome 157（/tmp/hic/tf3）

    @contract
    Scenario: H1.3 z 序按绘制顺序
      Given 两个重叠元素，后画者在视觉上在上
      When 在重叠点做命中
      Then 命中后画者
      And 与 DOM 树顺序无关

  Rule: 一次点击只能有一个消费者

    @contract @acceptance
    Scenario: H2.1 形态 B 的 window capture 仲裁研究
      Given DOM 图元挂在同一张 Leafer 主 canvas 内并与 Leafer 图元重叠
      When 在 window 上以 capture=true 监听 pointerdown/mousedown/click
      Then 若事件目标是 DOM 图元内部元素，`stopPropagation()` 阻止 Leafer 收到
      And 若事件目标就是画布本身，放行给 Leafer
      And 不得只拦 pointerdown（click 会另外派发一次）
      # 实测：拦后 Leafer 完全静默；只拦 pointerdown 时 leafer:rect:click 仍会触发

    @contract
    Scenario: H2.2 设计态让指针给画布
      Given 画布处于编辑态
      When 用户点在一个 DOM 图元上
      Then 应当选中该图元而不是与内部按钮交互
      And 运行态才把指针交给 DOM
      # 与 HtmlLiveLayer.vue 现有的 `pointerEvents: editing ? 'none' : 'auto'` 同源

    @contract @security
    Scenario: H2.3 主画布与独立叠层的 pointer-events 不同
      Given 为了「不抢事件」把 Leafer 主 canvas 设为 pointer-events:none
      When 用户点击该区域
      Then Leafer 也收不到事件（命中被整层吞掉）
      And 该做法不得用于 Leafer 主画布
      And 形态 A 的独立 overlay canvas 应设为 none，内部交互节点设为 auto
      # 实测：/tmp/hic/ov 中主 canvas 设 none 后 Leafer 完全没有 down/click

  Rule: 可编辑控件必须真能用

    @acceptance
    Scenario: H3.1 文本输入与选区
      Given drawable 内部有 `<input>`、`<textarea>`、可选中文本
      When 用户点击、键入、拖选
      Then 焦点落到对应控件，值真实改变
      And 拖选产生真实的 selectionStart/selectionEnd 与 window.getSelection()
      # 当前ComponentLayer已验证textarea/普通文本：npm run test:html-in-canvas:controls，DPR 1/2，初始及变换后。
      # 实测（/tmp/cuiprobe/in46.txt）：点击后 active=i，键入得到 "hello"；
      # textarea 拖选得到 selStart=7 selEnd=27；普通文本拖选得到 32 个字符的选区

    @acceptance
    Scenario: H3.2 原生控件与 IME（当前叠层输入已验，操作系统候选窗未验）
      Given drawable 内部有 `<select>`、`<input type="date">`、中文输入法
      When 用户操作它们
      Then 下拉框、日期面板、IME 组合串与提交都正常工作
      # 当前叠层：select真实键盘、date输入、CDP组合管线通过；不代表操作系统输入法或日历面板。
      # 实测（/tmp/cuiprobe/sel.txt）：sel="Alpha"；date 显示 年/月/日 与日历图标；
      # IME 组合 zhong → 提交 中，光标与焦点保持

    @contract @todo
    Scenario: H3.3 原生弹层（select 下拉、日期面板）的绘制归属
      Given 下拉/日历是浏览器自己的弹层，不属于 DOM 树
      When 它们在 drawable 上展开
      Then 必须确认它们出现在正确的视觉位置
      # 实测：/tmp/cuiprobe/sel-open.png 能看到下拉展开，位置正确
      # 未测：弹层是否被画进 canvas 像素（还是浏览器合成层直接覆盖）→ 若属于后者，
      # 导出/截图会缺弹层，必须记录为已知限制

  Rule: 交付门禁

    @security
    Scenario: 不得声称「事件只到 canvas」
      Given 任何关于事件路由的结论
      Then 必须给出一条真实点击的事件序列（谁的 down、谁的 click）
      And 必须覆盖「重叠」与「不重叠」两种位置
