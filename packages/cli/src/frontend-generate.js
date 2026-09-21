import path from "node:path";

export const DEFAULT_STUDIO_URL = "http://127.0.0.1:48081";

export function parseGenerateArguments(args) {
  let applicationCode;
  const modelCodes = [];
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === "--application") {
      applicationCode = args[index + 1];
      index += 1;
      continue;
    }
    modelCodes.push(value);
  }
  if (!applicationCode) throw new Error("缺少 --application <应用代码>");
  if (modelCodes.length === 0) throw new Error("请至少提供一个模型代码，例如 notice");
  return { applicationCode, modelCodes: [...new Set(modelCodes)] };
}

// Studio 只允许把页面写入应用自己的 src/views，避免生成结果落到错误目录。
export function assertProjectDirectory(application, cwd) {
  if (!application.frontendSourceDirectory) {
    throw new Error(`应用 ${application.applicationCode} 未配置前端源码根目录`);
  }
  const configured = path.resolve(application.frontendSourceDirectory);
  const expected = path.resolve(cwd, "src/views");
  if (configured !== expected) {
    throw new Error(`Studio 前端源码根目录为 ${configured}，当前项目应配置为 ${expected}`);
  }
}

async function requestJson(fetcher, url, init) {
  const response = await fetcher(url, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  if (!response.ok) throw new Error(`Studio 请求失败：HTTP ${response.status}`);
  const result = await response.json();
  if (result.code !== 0) throw new Error(result.msg || "Studio 返回错误");
  return result.data;
}

// 通过 Studio 授权 API 生成前端页面与菜单迁移；调用方负责先启动带 Studio 的应用。
export async function generateFrontend({ application, modelCodes, cwd, studioUrl, fetcher = fetch }) {
  const base = studioUrl.replace(/\/$/, "");
  const applications = await requestJson(fetcher, `${base}/studio/api/lowcode/application/list`, {
    method: "POST",
  });
  const target = applications.find((item) => item.applicationCode === application);
  if (!target) throw new Error(`Studio 中不存在应用 ${application}`);
  assertProjectDirectory(target, cwd);
  return requestJson(fetcher, `${base}/studio/api/lowcode/application/generate-frontend`, {
    method: "POST",
    body: JSON.stringify({ applicationId: target.id, modelCodes }),
  });
}
