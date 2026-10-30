# studio/scripts

平台侧脚本：应用通过 `studio` 子模块共享，不在各自仓库里复制第二套。

| 目录 | 内容 |
| --- | --- |
| `deploy/` | 发布套件的**唯一实现**：发行引擎 `deploy.sh`、宿主初始化 `bootstrap.sh`、运行编排 `docker-compose.yml`、站点模板 `nginx.conf`、`host-deploy.sh.tpl`、`templates/` 两个 env 模板、回归测试 `deploy.test.sh` |

应用仓库的 `scripts/` 只剩薄封装（`deploy.sh` / `bootstrap.sh` / `host-deploy.sh`），由
`code-studio add app` 生成，转调本目录。改发布行为只改这里。

## 契约（运行目录 `.env` 是唯一默认值来源）

| 变量 | 含义 |
| --- | --- |
| `APP_ID` | 应用标识；同时决定容器名与站点 `/srv/<APP_ID>` 挂载点 |
| `APP_RUNTIME` | `compose`（套件起容器）或 `systemd`（宿主单元托管） |
| `NGINX_MODE` | `managed`（渲染套件站点模板）或 `external`（站点由应用维护） |
| `APP_PORT` / `WEB_PORT` / `APP_IMAGE` / `WEB_IMAGE` | compose 运行态的端口与镜像 |
| `APP_SERVICE` | systemd 运行态的单元名 |
| `APP_ENV_FILE` / `APP_JAR_LINK` / `WEB_STATE_DIR` / `WEB_ROOT` | 应用环境、JAR 链接名、宿主发行根、容器内挂载根 |
| `HEALTH_ATTEMPTS` / `RELEASE_KEEP` | 验收窗口与保留的发行数量 |

回归测试：`bash scripts/deploy/deploy.test.sh`（纯文件系统，不碰 systemd/docker）。
