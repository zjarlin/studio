# 生成契约源码

实体、DTO、Service 接口和编译期契约由 source-generation 从 PostgreSQL 只读生成到构建输出，不物化到本目录。可编辑 Controller、ServiceImpl 和约定文件由模块根的 source-layout.properties 分配到功能模块。不要在这里增加业务实现。
