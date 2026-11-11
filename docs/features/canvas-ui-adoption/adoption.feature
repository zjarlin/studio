@canvas-ui @frontend @owner-frontend @pending-decision
Feature: 引入 canvas-ui 组件的范围、降级与许可证边界
  需求来源：用户会话（2026-11-11）「https://github.com/DavidHDev/canvas-ui.git 这个库直接引入，
  应该有很大用」。

  适用范围：ui 宿主的视觉特效组件；不涉及 canvas-kernel 的绘制底座。

  实测基线（2026-11-11）：
    - registry 条目：https://canvasui.dev/r/liquid-vue.json（39558 字节，单文件
      components/canvasui/Liquid.vue，1289 行，dependencies 为空）。
    - Vue 版目标 Vue 3.5；本项目 ui/package.json 为 vue 3.5.12。
    - 用真组件在 Electron 46 跑通：supportsHtmlInCanvas()=true，createLiquid 返回实例，
      source canvas 真实捕获到 DOM 像素（/tmp/cuilive/{liquid.html,r46.txt,m46-after.png}）。
    - 许可证：MIT + Commons Clause v1.0（LICENSE.md）。

  背景：README 称「Most components use the experimental HTML-in-canvas API ...
  Where it is not supported, components fall back to GPU overlays」。
  这个「探测 + 降级」范式正是本项目需要的，组件本身是次要收益。

  Background:
    Given canvas-ui 是 copy-in 源码而非 npm 依赖
    And 每个组件都自带能力探测与降级分支
    Then 引入决策必须同时覆盖：落地位置、引入数量、降级正确性、许可证

  Rule: 它的探测不够，必须在本项目加固

    @contract @security
    Scenario: U1.1 不得直接信任 supportsHtmlInCanvas()
      Given canvas-ui 的探测只检查 drawElementImage 与 requestPaint
      When 运行在 Electron 44.4.5 + flag
      Then 它返回 true，但几何不同步（能画不能点）
      And 因此本项目的任何封装必须先做「几何同步探测」再决定是否启用
      # 实测：/tmp/cuiprobe/e44-flag.txt —— supports=true；
      # 但 draw 到 (60,40) 后 btn.rect 仍是 20,10，elementFromPoint 落在 content 上

    @contract
    Scenario: U1.2 探测失败必须退回真 DOM，不得白屏
      Given 环境不支持或探测失败
      When 渲染组件
      Then 内容以普通 DOM 呈现且保持可交互
      And 不得出现空画布
      # 实测：/tmp/cuilive/m45-after.png —— Electron 45.3.0 未加 flag 时走 overlay 分支，
      # 内容仍可见（但 DOM 分支下 source canvas 尺寸为 300x150、content 为 0x0，属正常降级形态）

  Rule: 三条集成陷阱必须写进封装

    @contract @acceptance
    Scenario: U2.1 原生（drawable）分支必须给确定高度
      Given 组件模板的外层只有 `position: relative`
      When 原生分支生效（canvas 在流内）且父容器没有高度
      Then canvas 高度塌成 0/1px、content 为 0×0、画面全白
      And 使用时必须显式给高度（或父级 height:100% 且祖先有高度）
      # 实测：/tmp/cuilive/wrap.txt —— 无高度：canvas 420x0、intrinsic 840x1、像素全透明；
      # 给 180px：canvas 420x180、intrinsic 840x360、像素 17,34,51,255

    @contract
    Scenario: U2.1b 降级分支不需要高度，内容会自己撑开
      Given 原生能力不可用、走 DOM 降级分支
      When 父容器没有高度
      Then 内容按普通 DOM 排版自动撑开（实测 420x46），按钮可见可点
      And 因此「必须给高度」只约束原生分支，不得作为降级环境的约束
      # 实测：/tmp/cuilive/fb.txt —— wrapper1(无高度)=420x46，content1=420x46，
      # btn1 可见且点击成功（clicks b1=1）；给 120px 的 wrapper2 内容仍是 46 高

    @contract
    Scenario: U2.2 模板里的 layoutsubtree 与 content 共存
      Given 模板硬编码 `layoutsubtree="true"`
      And 运行时探测到 `content` 属性存在
      Then 两者共存时不冲突（以 `content="drawable"` 为准）
      And 升级组件版本时必须重新确认这一行为
      # 实测：/tmp/cuilive/wrap.txt —— 最终 attrs 为 content=drawable + layoutsubtree=true，
      # 像素正常

    @contract
    Scenario: U2.3 包住的内容会被整体光栅化
      Given 用 `<Liquid><整块内容/></Liquid>` 的包法
      When 被包内容包含一个每帧重绘的 canvas
      Then 内层重绘会触发外层 paint，像素正确
      And 帧率需单独实测后才可用于生产
      # 实测（Electron 46）：/tmp/cuilive/over.png 内容正确；
      # /tmp/cuilive/fps46.txt —— 内层 canvas 120fps、rAF 120fps、外层 paint 120/s，无降帧

  Rule: 落地位置与引入范围

    @contract @todo
    Scenario: U3.1 落点与命名
      Given 需要引入组件源码
      When 决定目录
      Then 落在 ui 宿主（ui/src/components/canvasui/）或独立视觉包
      And 不得放进 studio/packages/common/canvas-kernel（渲染底座不带视觉组件）
      And 必须保留上游文件头与来源说明（便于后续升级 diff）

    @contract @todo
    Scenario: U3.2 先引一个，验证整条链路
      Given 有 35 个组件可选
      When 开始接入
      Then 只引 1 个（建议 Ripple 或 Liquid）
      And 验证：能力探测、降级、像素、命中、体积、Electron 版本门槛
      And 通过后再批量引入

    @contract @todo
    Scenario: U3.3 WebGL 与 WebGPU 二选一
      Given 每个组件都有 WebGL 与 WebGPU 两个构建
      When 选择构建
      Then 默认选 WebGL（兼容面更广）
      And WebGPU 版需单独确认 Electron/浏览器门槛（Chrome 113+ / Safari 26+ / Firefox 141+）
      And 不得同时引入两套（体积翻倍）

  Rule: 许可证

    @security
    Scenario: U4.1 Commons Clause 的边界
      Given 许可证为 MIT + Commons Clause v1.0
      Then 可以用于本产品内部与对外交付的产品中
      And 不得单独销售、再分发或「移植后」分发这些组件本身
      And 保留版权与许可声明
      And 不得把 canvasui 目录作为独立包发布到任何 registry

  Rule: 交付门禁

    @acceptance
    Scenario: 不得把「画面好看」当作验收
      Given 任一组件标记为已接入
      Then 必须记录：Electron/浏览器版本、能力探测结果、降级路径、帧率、包体增量、许可证结论
      And 必须验证不可用环境下的表现（关 GPU / 旧 Electron）
