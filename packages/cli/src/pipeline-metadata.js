import path from "node:path";

// 数据库读取和编译交由 Studio；CLI 只消费编译结果，不重复实现元数据模型。
export async function metadataPipelineFiles({ root, relativeModule, applicationId, studioUrl, token, fetcher = fetch }) {
  const base = studioUrl.replace(/\/$/, "");
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  async function request(endpoint, method = "GET") {
    const response = await fetcher(`${base}/studio/api/lowcode/application/${endpoint}`, { method, headers, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`application metadata request failed: HTTP ${response.status}`);
    const result = await response.json();
    if (result.code !== 0) throw new Error(`application metadata request failed: ${result.msg ?? result.code}`);
    return result.data;
  }
  const applications = await request("list", "POST");
  const matches = applications.filter((application) => application.applicationCode === applicationId);
  if (matches.length !== 1) throw new Error(`expected one metadata application for ${applicationId}, found ${matches.length}`);
  const preview = await request(`preview?id=${encodeURIComponent(matches[0].id)}`);
  if (preview.applicationId !== applicationId) throw new Error("application metadata preview identity mismatch");
  const prefix = `.teamcity-${applicationId}/`;
  const directory = path.resolve(root, relativeModule);
  const seen = new Set();
  const files = [];
  for (const file of preview.files) {
    if (!file.filePath.startsWith(prefix)) continue;
    const target = path.resolve(directory, file.filePath);
    if (!target.startsWith(`${path.join(directory, `.teamcity-${applicationId}`)}${path.sep}`) || seen.has(target)) {
      throw new Error(`invalid deployment metadata path: ${file.filePath}`);
    }
    if (typeof file.content !== "string") throw new Error(`invalid deployment metadata content: ${file.filePath}`);
    seen.add(target);
    files.push([target, file.content]);
  }
  if (!files.some(([target]) => path.basename(target) === "docker-compose.yml")) {
    throw new Error("application metadata preview has no docker-compose.yml");
  }
  return files;
}
