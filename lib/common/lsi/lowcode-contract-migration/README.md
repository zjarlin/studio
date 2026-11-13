# 运行时契约快照解析

本模块只做一件事：把 `R__lowcode_runtime_contract_*.sql` 快照解析回 `LsiLowcodeRoute` /
`LsiLowcodeContract`，用于构建校验与回归测试。SQL 快照由人工维护，不存在渲染器。

支持 PostgreSQL（`$lowcode$…$lowcode$::JSONB`）与 SQLite（单引号文本字面量）两种既有格式，
方言由文件头 `-- SQL 方言: SQLITE` 判定。职责、API 与验证命令见 [AGENTS.md](AGENTS.md)。
