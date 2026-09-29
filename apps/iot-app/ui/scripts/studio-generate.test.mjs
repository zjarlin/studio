import assert from 'node:assert/strict'
import test from 'node:test'

import { generateFrontend } from './studio-generate.mjs'

test('按应用和模型代码请求 Studio 生成', async () => {
  const requests = []
  const fetcher = async (url, init) => {
    requests.push({ url, init })
    const data = url.endsWith('/application/list')
      ? [
          {
            id: 2,
            applicationCode: 'frontend-generation',
            frontendSourceDirectory: '/workspace/newiot/src/views'
          }
        ]
      : { createdFiles: ['Notice/index.vue'], skippedDirectories: [] }
    return new Response(JSON.stringify({ code: 0, msg: '', data }))
  }

  const result = await generateFrontend({
    args: ['--application', 'frontend-generation', 'notice', 'notice'],
    cwd: '/workspace/newiot',
    env: { STUDIO_URL: 'http://studio.test/' },
    fetcher
  })

  assert.deepEqual(result.createdFiles, ['Notice/index.vue'])
  assert.equal(requests[0].url, 'http://studio.test/studio/api/lowcode/application/list')
  assert.deepEqual(JSON.parse(requests[1].init.body), { applicationId: 2, modelCodes: ['notice'] })
})

test('拒绝写入其他前端项目', async () => {
  const fetcher = async () =>
    new Response(
      JSON.stringify({
        code: 0,
        msg: '',
        data: [
          {
            id: 2,
            applicationCode: 'frontend-generation',
            frontendSourceDirectory: '/other/src/views'
          }
        ]
      })
    )

  await assert.rejects(
    generateFrontend({
      args: ['--application', 'frontend-generation', 'notice'],
      cwd: '/workspace/newiot',
      env: {},
      fetcher
    }),
    /当前项目应配置为/
  )
})
