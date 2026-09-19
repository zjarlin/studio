import path from 'node:path'
import { pathToFileURL } from 'node:url'

const DEFAULT_STUDIO_URL = 'http://127.0.0.1:48081'

export function parseArguments(args) {
  let applicationCode
  const modelCodes = []
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]
    if (value === '--application') {
      applicationCode = args[index + 1]
      index += 1
      continue
    }
    modelCodes.push(value)
  }
  if (!applicationCode) throw new Error('缺少 --application <应用代码>')
  if (!modelCodes.length) throw new Error('请至少提供一个模型代码，例如 notice')
  return { applicationCode, modelCodes: [...new Set(modelCodes)] }
}

export function assertProjectDirectory(application, cwd) {
  if (!application.frontendSourceDirectory) {
    throw new Error(`应用 ${application.applicationCode} 未配置前端源码根目录`)
  }
  const configured = path.resolve(application.frontendSourceDirectory)
  const expected = path.resolve(cwd, 'src/views')
  if (configured !== expected) {
    throw new Error(`Studio 前端源码根目录为 ${configured}，当前项目应配置为 ${expected}`)
  }
}

export async function generateFrontend({ args, cwd, env, fetcher = fetch }) {
  const { applicationCode, modelCodes } = parseArguments(args)
  const studioUrl = (env.STUDIO_URL || DEFAULT_STUDIO_URL).replace(/\/$/, '')
  const applications = await requestJson(fetcher, `${studioUrl}/studio/api/lowcode/application/list`, {
    method: 'POST',
  })
  const application = applications.find((item) => item.applicationCode === applicationCode)
  if (!application) throw new Error(`Studio 中不存在应用 ${applicationCode}`)
  assertProjectDirectory(application, cwd)
  return requestJson(fetcher, `${studioUrl}/studio/api/lowcode/application/generate-frontend`, {
    method: 'POST',
    body: JSON.stringify({ applicationId: application.id, modelCodes }),
  })
}

async function requestJson(fetcher, url, init) {
  const response = await fetcher(url, {
    ...init,
    headers: { 'Content-Type': 'application/json' },
  })
  if (!response.ok) throw new Error(`Studio 请求失败：HTTP ${response.status}`)
  const result = await response.json()
  if (result.code !== 0) throw new Error(result.msg || 'Studio 返回错误')
  return result.data
}

async function main() {
  const result = await generateFrontend({
    args: process.argv.slice(2),
    cwd: process.cwd(),
    env: process.env,
  })
  if (result.createdFiles.length) console.log(`已生成：${result.createdFiles.join('、')}`)
  if (result.skippedDirectories.length) console.log(`已跳过已有目录：${result.skippedDirectories.join('、')}`)
  if (result.menuMigration) console.log(`菜单 Flyway 已写入：${result.menuMigration}`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
