# 前端源码编译

将低代码模型编译为一次性的 Vue 列表、查看弹窗和表单源码。`treeTable` 配置由 `TreeTableSourceRenderer` 生成树导航、节点筛选映射和拖拽逻辑，普通 CRUD 页面不受影响。

`RowNumberSourceRenderer` 为普通列表、左树右表及详情子表统一生成“行号”列，使用视图行索引和分页参数显示 `#1`、`#2`；主键继续作为内部操作身份。
