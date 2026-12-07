# online-coding 包级约定

## 定位

「浏览器里写 TypeScript、保存即部署」的平台内核。一个 val = 一份可独立部署的代码，
有触发方式（http / cron）、自己的 URL、自己的 SQLite、自己的密钥、线性的版本历史。

## 结构

- `shared/`：契约。跨 Worker 的消息类型只能从这里取。
- `backend/`：实现。存储、执行、调度、路由、编辑器页、自启动入口。
- `tests/`：`bun test`，内存库 + 临时目录，不碰宿主真实数据。
- 没有 `frontend/`，也不要新增：编辑器页是 `backend/studio-html.ts` 里的一个字符串。

## 边界

- **不监听端口**。`createOnlineCoding()` 返回 `handle(request)`；`Bun.serve` 由宿主或 `server.ts` 调。
- **库本体不读环境变量**。只有 `backend/server.ts` 这个可选入口读 `PORT` / `ONLINE_CODING_DATA_DIR`。
- **不硬编码宿主信息**：品牌、域名、IP、目录。示例值只用中性词。
- **不在宿主侧 eval**。执行只发生在 `backend/worker-entry.ts`。
- 新增能力优先加到 `OnlineCodingOptions` 或 `ValContext`，不要加隐式全局开关。

## 用户代码的能力面

`ValContext` 只有 `log` / `sql` / `env` / `val`。**不要**往里加 `fs`、`process`、`require`。
需要新能力时，先在契约里定义窄接口，再在 `worker-entry.ts` 里实现，保持「能力显式列出」。

## 隔离与限额

Worker 是线程级隔离，**不是安全边界**：`Bun.spawn`、原生模块在 Worker 里仍可用。
要硬隔离（内存上限、陌生代码）时，宿主应把执行器换成子进程或容器。本包不假装做到了。

## 调度

`@every N` / 五段 cron / `@hourly` 等别名，全部走 `parseSchedule`，非法表达式一律在写入前拒绝。
不用 `Bun.cron`：它写 OS 调度器，进程死了还会触发，对「平台里的一条 val」来说边界太宽。
