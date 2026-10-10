# 低代码元数据

本模块只定义可序列化的低代码 LSI、数据库读取边界、继承与查询规则。数据库、Studio 和其他元数据提供端都应先收敛到这里的结构；源码、DDL、文档和迁移渲染由独立编译器消费这些结构。

查询条件的 `fieldCode` 支持单层引用关联标量路径（如 `owner.name`），目标模型须在编译目录中，`paramName` 仍独立定义 HTTP 参数名。集合字段路径不参与此查询编译，集合筛选继续使用关联编号。

详情工作台支持 `source: CUSTOM_PANEL` 与 `componentKey`。键只能使用稳定功能标识，宿主在 DetailWorkspacePanel 注册组件；元数据不能携带任意 import 路径。生成器以 `{modelCode,id}` 传递聚合身份，面板保存后发出 refresh。

详情工作台支持 `imageProperty`、`imagePosition=LEFT|RIGHT`、`summaryColumns=1..4`；JSON reader、传输契约、前端生成和 Studio 编辑器需同步维护。

左树右表支持 `treeTable.nodeTypeProperty` 与 `treeTable.nodeTypeDisplayValues`。前者保留节点类型供筛选映射使用；后者非空时只对这些节点类型显示类型标签，未配置时保持原有标签行为。

构建使用 PostgreSQL JDBC，不再维护元数据文件快照。配置、边界和验证见 [AGENTS.md](AGENTS.md)。
