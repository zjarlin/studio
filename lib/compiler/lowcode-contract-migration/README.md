# 低代码契约迁移编译器

本模块把模块级路由与契约 LSI 生成为可重复执行的 Flyway SQL，并提供同格式解析能力用于构建校验和回归测试。

支持 PostgreSQL 与 SQLite 两种渲染，默认保持 PostgreSQL。职责、API 和实际数据库验证命令见 [AGENTS.md](AGENTS.md)。
