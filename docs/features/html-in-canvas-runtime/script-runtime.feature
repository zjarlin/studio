@html-in-canvas @runtime @frontend @owner-canvas @explored
Feature: drawable 内的脚本执行与前端框架运行时
  需求来源：用户会话（2026-11-11）「我想让 html 支持 <script>，其实 svg 可以合入 html，
  以及伪 vue 我也想支持 <script>；现有的 leafer 能解决吗」。以及后续「在线 IDE 完整开发体验」。

  适用范围：图元 HTML 的运行时层（canvas-kernel 的 template/ 与 run 期）；
  不改 Leafer 内核。

  当前构建期注册组件的完成切片在 ../../finished/html-in-canvas-component-layer/。
  它不编译作者模板、不放宽 CSP、不删除图元表达式或 VB/业务脚本引擎。

  历史运行时编译实测基线（Chrome 157 零 flag；Electron 46）：
    - 字面量 <script> 执行；动态创建并 append 执行；innerHTML 不执行。
    - Vue 3.5.12 运行时编译（createApp + template + mount 到 drawable 内的 div）全功能正常：
      v-for / computed / @click / v-model 均可用，点击使 total 3 → 6，自动重绘 10 次。
    - Shadow DOM 宿主可画、内部按钮可点，但 Shadow 内部 <script> 不执行。
    - 实验目录：/tmp/hic/ch157/{vue,cspd2}、/tmp/hic/sh。

  背景：作者 HTML 继续走 iframe + srcdoc，隔离策略不因光栅化改变。
  可信组件直接运行 Vue；它的脚本执行与画成像素是两个独立机制。

  Background:
    Given 图元 HTML 里可能包含脚本与前端框架模板
    And 直接 DOM 中的可信组件与主文档同权限，作者 HTML 保持 iframe 沙箱
    Then 是否执行取决于「如何插入脚本」，不取决于 HTML-in-Canvas

  Rule: 脚本执行的三条真实规则

    @contract @acceptance
    Scenario: R1.1 字面量与动态创建都执行
      Given drawable 内的 HTML
      When 文档里写了字面量 `<script>`
      Then 脚本执行，可修改 DOM（实测把 pending 改成 SCRIPT-RAN）
      When 用 `createElement('script')` + `textContent` + append
      Then 同样执行

    @contract
    Scenario: R1.2 innerHTML 注入的脚本不执行
      Given 用 `innerHTML` 或 `insertAdjacentHTML` 插入带 `<script>` 的字符串
      When 期待脚本运行
      Then 不会执行
      And 这不是 HTML-in-Canvas 的限制，是 HTML 规范对 innerHTML 的一贯行为
      And 实现方必须显式告知用户，不得静默失败

    @contract
    Scenario: R1.3 Shadow DOM 的脚本边界与普通 DOM 一致
      Given 把内容放进 Shadow Root
      Then 样式隔离生效、内容可被绘制、内部按钮可点
      And 历史样例中注入的 `<script>` 未执行
      And 不能只凭是否位于 Shadow Root 推断脚本执行，必须同时说明插入方式与 CSP

  Rule: Vue 这类运行时编译可以直接跑

    @acceptance
    Scenario: R2.1 运行时编译需要 unsafe-eval
      Given 使用 Vue 3 的运行时编译器（template 字符串在浏览器里编译）
      When 页面 CSP 不含 `unsafe-eval`
      Then 编译失败
      And 该研究环境曾放行 `script-src 'self' 'unsafe-inline' 'unsafe-eval'`
      And 当前构建期预编译组件不要求新增这些 CSP 权限
      # 实测：/tmp/hic/ch157/cspd2 加这三项后 Vue 跑通；缺 unsafe-eval 直接报错

    @contract
    Scenario: R2.2 发布侧 CSP 必须按实际宿主复核
      Given 桌面壳 runtime.cjs 含 'unsafe-eval'
      And Web 宿主 nginx 未下发 CSP
      Then 这些只说明历史原型的运行时编译前提
      And 当前切片不引入运行时编译，不以放宽宿主 CSP 为接入条件

    @acceptance
    Scenario: R2.3 交互与响应式在 drawable 内成立
      Given 一个 Vue 组件挂载在 drawable 内的 div 上
      When 用户点击其按钮
      Then 状态按 Vue 语义更新
      And 像素随 DOM 更新重绘，ComponentLayer 负责必要的 requestPaint 调度
      And v-model 双向绑定正常
      # 实测：3 次点击 total 3→6，期间自动 paint 10 次

  Rule: 脚本的权限边界要写清

    @security
    Scenario: R3.1 同权限，不是沙箱
      Given drawable 内的脚本
      Then 与主文档同权限：可读 localStorage、可读 document.body、可发请求
      And 受父文档 CSP 约束（default-src 'none' 时 fetch/XHR/外链 script/img/new Function 全部被拦）
      And 不得把「画进 canvas」误解为「被隔离」

    @security
    Scenario: R3.2 不可信 HTML 仍然只能走 iframe
      Given 内容来自不可信来源
      When 决定承载方式
      Then 必须继续使用 iframe + sandbox + 快照
      And 不得为了「能跑脚本」而把不可信内容放进主文档的 drawable
      # 原因见 ../html-in-canvas-embedding/ E2.x：sandbox 与跨源 iframe 根本画不出像素

  Rule: 对「在线 IDE」诉求的边界

    @contract @todo
    Scenario: R4.1 编辑器类组件（Monaco）能否搬进 drawable
      Given Monaco 依赖真实输入、选区、剪贴板、滚动
      When 把它放进 drawable
      Then 输入/选区/IME 已实测可行（见 hit-testing.feature H3.x）
      And 仍需单独验证：滚动条、右键菜单、拖拽、多光标、剪贴板
      And 未验证前不得承诺「完整在线 IDE」

    @contract @todo
    Scenario: R4.2 编译时下沉到运行时是另一件事
      Given 用户提出「把编译放到运行时」
      Then 必须区分两件不同的事：
        1) DOM+框架在画布里跑（本 feature，已可行）
        2) 把框架编译产物变成画布绘制指令（未验证，收益不明）
      And 只能先做 1，不得把 1 的结论挪用为 2 的可行性证明

  Rule: 交付门禁

    @acceptance
    Scenario: 不得只验证「脚本能跑」
      Given 任一脚本能力标记为完成
      Then 必须同时验证：脚本执行、状态更新、像素重绘、CSP 前提
      And 必须注明承载方式（字面量/动态创建/innerHTML）
