# 低代码元数据

本模块只定义可序列化的低代码 LSI、数据库读取边界、继承与查询规则。数据库、Studio 和其他元数据提供端都应先收敛到这里的结构；源码、DDL、文档和迁移渲染由独立编译器消费这些结构。

详情工作台支持 `source: CUSTOM_PANEL` 与 `componentKey`。键只能使用稳定功能标识，宿主在 DetailWorkspacePanel 注册组件；元数据不能携带任意 import 路径。生成器以 `{modelCode,id}` 传递聚合身份，面板保存后发出 refresh。

详情工作台支持 `imageProperty`、`imagePosition=LEFT|RIGHT`、`summaryColumns=1..4`；JSON reader、传输契约、前端生成和 Studio 编辑器需同步维护。
