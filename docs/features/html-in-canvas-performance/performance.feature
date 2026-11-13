@html-in-canvas @performance @canvas @owner-canvas @verified
Feature: 当前 ComponentLayer 独立叠层的可复现性能测量
  当前独立叠层与旧 render.after 共享主画布原型不同，旧数字不作为预算。
  证据：measurements-20261113.json；182:/opt/feature-template-20261113/logs/component-layer-performance-final.log。

  Rule: 只测当前真实 API
    Scenario: P1.1 九种组合实际挂载原生叠层
      Given 实际 ComponentLayer 与固定简单 Vue 图元
      When 测量 20、200、800 个实例的 static、10Hz reactive 与 continuous 场景
      Then 每场 reason 为 native，实例数等于输入数量
      And CSS 尺寸 1000x640、DPR 2、backing 尺寸 2000x1280
      And JSON 保存实现 SHA256、依赖与浏览器版本、硬件与负载条件

  Rule: 统计必须说明定义
    Scenario: P2.1 帧与绘制分别记账
      Given 每场预热 1000ms 后采样约 3000ms
      When 采集 RAF 间隔与 ComponentLayer paintCount
      Then 记录帧数、paint 数、数据更新数、平均 RAF fps
      And 记录 250ms 窗口 FPS p05、p50、p95 与帧间隔 p50、p95、p99
      And 不将 RAF 吞吐称为 GPU 呈现帧率或生产容量 SLA

    Scenario: P2.2 不把静态轮询与动态绘制混淆
      Given 固定可见画布与相同元素结构
      When 采样 static 场景
      Then 测量窗口 paint 增量为零
      And reactive 与 continuous 必须实际产生 paint
      And 不设置未经目标设备测量的 FPS 通过阈值

  Rule: 清理与证据保持真实
    Scenario: P3.1 卸载后停止所有测量和绘制
      Given 每个场景独立浏览器 context
      When 完成采样并拍摄渲染态截图后卸载 ComponentLayer
      Then active 实例为零且 mounts 等于 unmounts
      And 画布断开，paint、RAF、数据更新计数停止
      And 浏览器无 pageerror 或 console warning/error
      And 最终关闭浏览器与 Vite，不改核心或生产服务

    Scenario: P3.2 负载和硬件限制随结论发布
      Given 最终窗口暂停其他 Agent 的构建浏览器与迁移任务
      Then 保留主机 loadavg 和普通服务仍运行的事实
      And 注明 headful Xvfb、软件绘制、Vite 开发转换与简单视觉限制
      And 旧原型与并发负载试跑不混入最终结果
      # 验收：在182隔离ui目录运行 node scripts/verify-html-in-canvas-performance.mjs。
