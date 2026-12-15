@industrial-symbol-workshop @owner-canvas @owner-frontend @active
Feature: 图元工坊在线发布三维设备
  Rule: 工坊与画面共享目录，图元实例由工业视口统一渲染
    Scenario: W1.1 选择图元维度
      Given 有图元权限的作者打开图元工坊
      When 切换到三维图元并刷新
      Then 可看到内置设备和已发布的三维图元，二维图库不混入三维设备
    Scenario: W1.2 预览与发布
      Given 作者新建三维图元
      When 编辑声明式 Vue 组件或选择 GLB 素材并发布
      Then 预览显示实际几何，错误源码不能发布，新图元在画面编辑器可用
    Scenario: W1.3 保存与回放
      Given 在三维画面添加已发布的设备
      When 保存后重新打开或运行画面
      Then 保留设备几何、端口及修订信息，各实例共享相机和渲染器
    Scenario: W1.4 通过图元工坊使用 GLB
      Given 桌面和手机工作台均不再单列模型素材
      When 通过旧模型链接进入工坊
      Then 地址归一到三维图元并保留宿主参数
      And 新建图元时可按分类和名称查找 GLB、预览并发布，既有模型标识不变
    """
    ```sh
    node scripts/verify-industrial-symbol-workshop.mjs
    ```
    """
