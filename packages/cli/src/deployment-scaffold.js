import { readFileSync } from "node:fs";

// 发布套件的唯一实现在 studio/scripts/deploy（deploy.sh / bootstrap.sh / compose / nginx）。
// CLI 只生成应用侧的薄封装：参数与端口写进 .env，逻辑一律转调 studio，不再各写一份。
const KIT = "studio/scripts/deploy";
const TEMPLATE_ROOT = new URL("../templates/deployment/", import.meta.url);

// 默认端口与已上线应用一致，只是起点：同一宿主上第二个应用必须换端口，
// 否则 compose 发布时 48088 已被占用，容器起不来。CLI 允许 --app-port/--web-port 覆盖。
export const DEPLOYMENT_PORTS = Object.freeze({app: 48088, web: 48220});

function parsePort(label, value, fallback) {
  if (value === undefined) {
    return fallback;
  }
  const text = String(value).trim();
  if (!/^[0-9]+$/.test(text)) {
    throw new Error(`--${label} must be an integer port: ${value}`);
  }
  const port = Number(text);
  if (port < 1024 || port > 65535) {
    throw new Error(`--${label} must be between 1024 and 65535: ${value}`);
  }
  return port;
}

// 应用端口与站点端口必须不同：两者共用宿主回环地址。
export function resolveDeploymentPorts(values = {}) {
  const app = parsePort("app-port", values["app-port"], DEPLOYMENT_PORTS.app);
  const web = parsePort("web-port", values["web-port"], DEPLOYMENT_PORTS.web);
  if (app === web) {
    throw new Error(`--app-port and --web-port must differ: both ${app}`);
  }
  return {app, web};
}

function template(name, values) {
  const source = readFileSync(new URL(name, TEMPLATE_ROOT), "utf8");
  return source.replace(/\{\{([A-Z_]+)\}\}/g, (_marker, key) => {
    if (values[key] === undefined) {
      throw new Error(`deployment template ${name} requires ${key}`);
    }
    return values[key];
  });
}

export const SCRIPTS_README = `# scripts

应用专属脚本：发布、宿主初始化、一次性运维。

通用逻辑不留在本目录——发布引擎与编排在 \`${KIT}\`（随 studio 子模块发布），
这里只有薄封装，避免每个应用各写一份 deploy/compose/nginx。

| 文件 | 用途 |
| --- | --- |
| \`deploy.sh\` | 发布：转调 \`${KIT}/deploy.sh\`（落发行目录、切相对链接、重建运行态、健康验收、失败回滚） |
| \`bootstrap.sh\` | 宿主初始化（幂等）：转调 \`${KIT}/bootstrap.sh\`，生成部署参数与应用环境文件（0600） |
| \`host-deploy.sh\` | 宿主 sudo 包装样板：安装成 \`/usr/local/sbin/<app>-deploy\`，供 TeamCity 调 root |

运行目录（AGENTS.md 的 Docker 数据目录约定）：\`/root/DockerCompose/<app>/\`。

## 两种运行态（\`.env\` 的 APP_RUNTIME 决定）

| APP_RUNTIME | 引擎做什么 | 运行目录 |
| --- | --- | --- |
| \`compose\`（默认） | 安装套件 compose 并 \`docker compose up -d\` | \`.env\`（部署参数）+ \`.app.env\`（容器环境）+ \`backend/\`、\`web/\` |
| \`systemd\` | 只切发行链接并 \`systemctl restart $APP_SERVICE\` | \`deploy.env\`（部署参数）+ 应用自己的 \`.env\` + \`releases/\` |

站点配置由 \`NGINX_MODE\` 决定：\`managed\` 渲染套件站点模板；\`external\` 表示站点由应用自己维护（例如独立 nginx 容器）。

## 首次部署

\`\`\`bash
sudo bash scripts/bootstrap.sh                       # 建运行目录与 0600 的 env 文件
# 填部署参数与应用环境（DB_PASSWORD、JWT_SECRET、ADMIN_PASSWORD_HASH 必填）
sudo install -m 755 scripts/host-deploy.sh /usr/local/sbin/<app>-deploy
echo 'teamcity-agent ALL=(root) NOPASSWD: /usr/local/sbin/<app>-deploy *' \\
  | sudo tee /etc/sudoers.d/<app>-deploy && sudo chmod 440 /etc/sudoers.d/<app>-deploy
\`\`\`
`;

// runtime：compose（默认，套件自己起容器）或 systemd（应用由宿主单元托管）。
// nginx：managed（套件渲染站点配置）或 external（站点由应用自己维护）。
export function deploymentScaffoldFiles(applicationId, options = {}) {
  const ports = options.ports ?? DEPLOYMENT_PORTS;
  const values = {
    APPLICATION_ID: applicationId,
    APP_ID_DB: applicationId.replace(/-/g, "_"),
    APP_PORT: String(ports.app),
    WEB_PORT: String(ports.web),
    APP_RUNTIME: options.runtime ?? "compose",
    NGINX_MODE: options.nginx ?? "managed",
  };
  return [
    ["scripts/deploy.sh", template("deploy.sh.tpl", values), 0o755, true],
    ["scripts/bootstrap.sh", template("bootstrap.sh.tpl", values), 0o755, true],
    ["scripts/host-deploy.sh", template("host-deploy.sh.tpl", values), 0o755, true],
    ["scripts/README.md", SCRIPTS_README, 0o644, false],
  ];
}
