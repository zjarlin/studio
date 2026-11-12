@html-in-canvas @platform @owner-backend @explored
Feature: HTML-in-Canvas 的平台可用性与版本门槛
  需求来源：用户会话（2026-11-10 起）「HTML-in-Canvas 到底能不能跑、Electron 要不要升、
  浏览器不设置能不能跑」。

  适用范围：Electron 桌面壳版本锁定、Web 宿主的浏览器基线、能力探测的唯一入口。

  实测基线（2026-11-11，本机 macOS，dpr=2）：
    - Chrome 157.0.8103.39 正式版、全新 profile、零 flag：全链路可用。
    - Electron 44.4.5 / Chromium 152：默认不可用；加 flag 只到「能画不能点」。
    - Electron 45.3.0 / Chromium 156：默认不可用；加 flag 完整可用（含几何同步）。
    - Electron 46.0.0-alpha.9 / Chromium 159：默认可用，零 flag。
    - 实验目录：/tmp/cuiprobe（p*.html + run*.cjs）、/tmp/hice/{e44,e46}。

  本次 ComponentLayer 切片在 Chrome for Testing 157.0.8103.78、Linux/Xvfb、
  DPR 1/1.5/2 验收；证据归档到 ../../finished/html-in-canvas-component-layer/。
  Electron 本轮没有升级或复测。44.4.5 原生路径不可用时走普通 DOM，
  原生桌面验收与升级仍是 P2 待办，不能把 Chrome 的结果挪用于 Electron。

  Background:
    Given 判定只认「画得出像素」且「命中区跟着绘制坐标走」两件事同时成立
    And 只有 `drawElementImage` 存在、但 `elementFromPoint` 不跟随的版本，一律算不可用
    And 所有结论必须注明 Electron 版本、Chromium 版本与是否加 flag

  Rule: 能力探测是唯一开关，不按 UA 猜

    @contract @acceptance
    Scenario: P1.1 探测必须同时检查绘制与几何两条腿
      Given 一个候选运行环境
      When 执行能力探测
      Then 至少检查 `canvas.getContext('2d').drawElementImage` 是函数
      And 至少检查 `canvas.requestPaint` 是函数
      And 必须额外检查 `canvas.updateElementGeometry` 或 `elementFromPoint` 跟随绘制坐标
      And 只查前两项的实现（如 canvas-ui 的 supportsHtmlInCanvas）会把 Electron 44 误判为可用
      # 实测：/tmp/cuiprobe/e44-flag.txt —— supports=true，但 hitAtDrawnBtnCenter 落在 content 上

    @contract
    Scenario: P1.2 两代属性名都要认
      Given Chromium 152 只有 `layoutsubtree`
      And Chromium 156+ 才有 `content` 属性
      When 初始化捕获
      Then 用 `'content' in canvas` 判断代际
      And 有 `content` 时设 `content="drawable"` 并给子元素加 `drawable`
      And 无 `content` 时退回 `layoutsubtree=""`
      # 实测：Chromium 152 上 canvas.content === undefined；159 上默认值是 "fallback"

    @contract
    Scenario: P1.3 不可用时降级到 DOM，而不是白屏
      Given 环境不支持
      When 渲染一个含 HTML 的图元
      Then 内容仍以普通 DOM 呈现且可交互
      And 不抛异常、不出现空白画布
      # 实测：/tmp/cuilive/m45-after.png —— 45.3.0 未加 flag 时，
      # canvas-ui 走 overlay 分支，画面仍有内容

  Rule: Electron 的地板线由几何同步决定

    @acceptance @todo
    Scenario: P2.1 桌面壳升级到 ≥46（或 45 + flag）
      Given 项目桌面模板当前锁定 electron 44.4.5
      When 决定升级目标
      Then 优先升到 46 稳定版（零 flag，不自带实验开关负担）
      And 若必须停在 45，则必须显式 `appendSwitch('enable-experimental-web-platform-features')`
      And 44.4.5 不得启用原生 drawable 路径，普通 DOM 回退仍可用
      # 实测：44.4.5 + flag 时 btn.getBoundingClientRect() 恒为布局位置 20,10，
      # 而像素画在 80,50 —— 视觉与命中区分离，见 /tmp/cuiprobe/b44.txt

    @contract @todo
    Scenario: P2.2 flag 只有一个有效写法
      Given 需要打开实验特性
      When 设置启动参数
      Then 只能使用 `enable-experimental-web-platform-features`
      And `--enable-blink-features=CanvasHTMLContent` 等写法一律无效
      And 不能用 `--headless` 或 `show:false` 验证，因为不会触发 paint

    @contract
    Scenario: P2.3 Web 宿主不需要任何设置
      Given Chrome 157+ 正式版
      When 用户不做任何浏览器设置
      Then 特性默认可用，无需 chrome://flags、无需 origin trial 令牌
      # 推理：Chromestatus 5172548013916160 标 desktop/android/webview = 157，flag:false。
      # 实测侧证：Chrome 157 全新 profile 零 flag 跑通（/tmp/cuilive/chrome157.png）

  Rule: WebGL/WebGPU 是第二道独立门

    @contract
    Scenario: P3.1 特效类组件的可用性不等于 HTML-in-Canvas 的可用性
      Given 一个基于 WebGL 流体/位移的组件
      When 判断它能否工作
      Then 除了 HTML-in-Canvas，还必须满足 WebGL2 与浮点渲染目标
      And 必须检查 `EXT_color_buffer_float` 或 `EXT_color_buffer_half_float`
      And 任一缺失时应整体降级，不得只降一半
      # 实测：Electron 44 关闭硬件加速时 webgl2=false，三个扩展全 false（/tmp/cuiprobe/e44-def.txt）；
      # 开启 GPU 后 45/46 全部为 true。因此「无 GPU / 软渲染」是一等降级场景

  Rule: 交付门禁

    @acceptance
    Scenario: 不得用单一版本的结果代表全部环境
      Given 平台矩阵标记为完成
      Then 必须写明 Electron 版本 + Chromium 版本 + 是否加 flag
      And 至少覆盖 Web（Chrome）与桌面（Electron）两条路径
      And 仅 Chrome 的实现切片单独归档，不得据此标记平台矩阵全部完成
