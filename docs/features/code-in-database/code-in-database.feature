@code-in-database @owner-canvas @pending
Feature: 将代码存入数据库
  在图元工坊中存储最纯粹的多文件组件，每个组件可独立预览和修改，
  并将运行产生的 DOM 通过 HTML-In-Canvas 栅格化到 canvas。
  现有全部界面和组件都以可编辑源码图元及 Canvas 图纸承载，接口在接口库中实际接通。
  2026-11-13 用户明确此 feature 优先级最高；图元全局共享，菜单由角色授权。
  本文件是完整需求契约；第一阶段已有实现，未取得对应证据的场景仍不算通过。
  验收标记 M/P/B/R 的完整命令及缺失情况见同目录 README.md。

  Background:
    Given 组件源码资产、编译产物与画布运行实例分别管理
    And 组件通过声明的输入输出与宿主能力连接数据及业务环境
    And 数据库中的源码不会因存储位置改变而自动获得宿主执行权限

  Rule: 数据库保存完整可编辑的多文件组件

    # 验收：M + P + B。
    Scenario: D1.1 保存并重新打开多文件组件
      Given 作者创建了入口 Vue SFC、TypeScript 模块、子组件和样式文件
      When 在图元工坊保存并重新打开该组件
      Then 文件内容、目录、入口及依赖声明完整恢复
      And 相对导入可以解析到包内对应文件
      And 保存对象包含源码而不只是宿主注册键或编译产物

    # 验收：M + P + B。
    Scenario: D1.2 编译失败可以定位且不覆盖可用版本
      Given 作者修改的文件存在类型语法、导入或模板编译错误
      When 工坊编译并刷新预览
      Then 显示对应文件与可定位的错误信息
      And 编辑草稿保留且不会把失败产物替换为已发布可用版本
      And 缺失依赖和不支持的语言能力被明确报告

    # 验收：P + B。
    Scenario: D1.3 全局源码变更遵守版本与菜单角色权限
      Given 一个组件版本已被画面引用
      When 获准作者保存新版本或遇到并发修改
      Then 新旧源码及产物的对应关系可追溯
      And 并发冲突明确提示且不静默覆盖他人的修改
      And 已引用版本不会因编辑草稿而改变
      And 未授权主体不能读取或修改该源码资产
      And 获准角色无需租户上下文即可读写全局图元
      And 切换租户不会切换成另一份同名图元目录

    # 验收：M + P + B；完整 npm 锁及断网运行证据。
    Scenario: D1.4 多文件组件使用精确版本的 npm 依赖
      Given 源码声明真实 npm 包及精确版本并引用包内子组件和 TypeScript
      When 编译、保存、重开并在 Canvas 放置实例
      Then npm 传递依赖与实际编译内容可追溯且不静默切换版本
      And 未声明依赖或解析失败保留草稿并阻止覆盖可用版本
      And 已保存产物运行时不依赖再次从 npm 下载源码
      And 原有作者 sandbox 与业务授权边界保留

  Rule: 组件以最小边界独立创作与复用

    # 验收：M + B。
    Scenario: D2.1 单独预览和修改子组件
      Given 源码包包含页面入口与可独立配置输入的子组件
      When 作者选中子组件并设置预览输入及示例数据
      Then 无需启动整张业务页面即可观察该组件
      And 修改其模板、逻辑或样式后可以查看更新结果
      And 编译诊断指向当前文件且不丢失其他文件的编辑内容

    # 验收：M + P + B。
    Scenario: D2.2 提取纯组件并显式声明宿主依赖
      Given 现有页面包含可复用展示组件与宿主配置或请求调用
      When 作者将展示组件提取为独立资产
      Then 组件公开输入输出并保留自身局部状态
      And 外部配置、主题、翻译、数据与导航依赖被明确声明和适配
      And 不依赖未声明的应用别名、路由上下文或全局变量
      And 其他组件可按明确版本复用该资产

  Rule: 真实组件的 DOM 持续参与 canvas 绘制

    # 验收：B + R。
    Scenario: D3.1 数据库组件通过原生 HTML-In-Canvas 绘制
      Given 浏览器通过原生绘制能力探测且组件已完成受控编译和挂载
      When 将数据库中的组件资产放入画布
      Then 组件 DOM 由浏览器栅格化到 canvas
      And 证据包含实际 canvas 区域的绘制结果
      And 输入或局部状态变化后画布反映新的组件内容
      And 画布结果不依赖只绘制一次的静态截图

    # 验收：B + R。
    Scenario: D3.2 交互与组件生命周期保持一致
      Given 同一组件资产在画布上存在独立实例
      When 用户在运行态点击、输入并移动或缩放画面
      Then 交互命中与显示几何一致且实例局部状态互不串扰
      When 实例卸载或替换
      Then 定时器、订阅与绘制资源释放且失效异步结果不再更新实例

    # 验收：B + R。
    Scenario: D3.3 能力缺失和执行失败可区分
      Given 当前环境缺少原生绘制能力或组件发生执行错误
      When 工坊预览或运行画面
      Then 能力回退与组件错误分别呈现可定位原因
      And DOM 回退不会被记录为原生 canvas 验收通过
      And 不通过放开未声明的宿主访问来绕过运行错误

  Rule: 迁移后删除重复实现并保留细粒度维护能力

    # 验收：M + P + B + R；附迁移前后清单与对应版本差异。
    Scenario: D4.1 现有页面由数据库组件资产组合承载
      Given 已记录待迁移页面的交互、数据、权限和视觉基线
      When 页面及其可复用部分迁移到工坊并完成行为对照
      Then 页面可通过保存的组件资产组合运行
      And 每个提取出的组件仍可独立预览、修改和版本化
      And 固定版本资产已发布为 SCREEN 菜单并证明获准角色可见、未获准角色拒绝
      And 同一获准角色在两个租户看到同一全局图元
      And 完成引用审计且宿主入口已替换后，被资产替代的重复源码及专用绘图代码可以移除
      And 迁移记录列出实际覆盖页面、删除范围和未迁移依赖
      And 通用运行基础设施与业务授权边界继续保留

    # 验收：M + P + B + R；覆盖清单必须从当时真实源码重新生成。
    Scenario: D4.2 所有现有界面有对应源码图元、图纸和接口
      Given 全量清单覆盖现有页面、子组件、独立组件及宿主入口
      When 完成此 feature 的迁移
      Then 每个条目有已保存源码资产和可运行 Canvas 图纸的对应关系
      And 现有接口调用在接口库具有真实参数与响应映射并实际执行
      And 路由、全局组件、自动导入、状态及权限依赖已适配且行为对照通过
      And 仅生成清单、布局计划、接口 URL 或宿主注册键的条目不算完成

  Rule: 第一阶段源码编译遵循受控包边界
    # 验收：M；这不代替原始 D1–D4 场景的持久化与浏览器证据。
    Scenario: D5.1 多文件编译与明确失败诊断
      Given version 1 源码包声明 Vue 入口、文件文本与 vue/echarts 依赖
      When 编译包含 TS、JS、子组件及本地 CSS 的依赖闭包
      Then 产物通过既有 scada 消息协议在受限 iframe 中挂载
      And 路径穿越、重复文件、缺失导入、未声明包、循环依赖和超限均返回文件诊断
      And 不执行任意 npm 下载或在宿主执行作者代码
      And 编译失败时不返回可替换已发布版本的部分产物

      ```bash
      node --test studio/packages/biz/scada-symbols/frontend/graphics/symbol-source-package/*.test.mjsgraphics/symbol-source-package/*.test.mjs
      ```


  Rule: HTTP 保存必须落到真实隔离数据库
    # 验收：ui/scripts/verify-code-in-database-http.mjs，详见 README 的隔离 HTTP 记录。
    Scenario: D6.1 浏览器真实保存重开与修订失败不破坏已存版本
      Given 临时后端以随机回环端口和全新 SQLite 启动，并开启令牌与权限校验
      When 浏览器使用测试种子账号登录、编辑多文件组件并通过真实资产接口保存
      Then 物理 SQLite 行同时保存源码包与编译 HTML
      When 整页重载、重新登录并通过 GET 重新打开后编辑保存第二修订
      Then 浏览器和数据库都读取到新版本
      When 提交非法入口或过期修订
      Then 真实接口分别返回业务码 400 与 409，当前数据库资产不变
      And 验收结束关闭临时进程并删除临时数据库，不触碰生产服务

      ```bash
      cd ui
      CODE_PACKAGE_JAVA=/java/bin/java CODE_PACKAGE_BACKEND_JAR=/backend.jar CHROME_EXECUTABLE=/browser/chrome-linux64/chrome node scripts/verify-code-in-database-http.mjs
      ```
