/**
 * npm 注册表的只读查询。
 *
 * 页面不再直接 `fetch`：第三方 URL 的请求形状收敛在这里，页面只消费「版本号或无效」。
 * 查询固定 `credentials: 'omit'`，不携带任何宿主会话。
 */
export async function fetchLatestNpmVersion(name: string, signal: AbortSignal): Promise<string | null> {
    const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/latest`, {
        credentials: 'omit',
        signal
    })
    if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
    }
    const { version } = await response.json() as { version?: unknown }
    if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) {
        return null
    }
    return version
}
