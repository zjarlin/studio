import { expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { strToU8, zipSync } from 'fflate'

const deployScript = join(import.meta.dir, '..', 'deploy.js')
const manifest = { schemaVersion: 1, hostApi: 1, id: 'std-plugin-example', name: 'Example', publisher: 'example', version: '1.0.0', entry: { backend: 'backend/index.mjs' } }

async function makeProject() {
  const dir = await mkdtemp(join(tmpdir(), 'std-plugin-deploy-'))
  const artifact = join(dir, `${manifest.id}-${manifest.version}.stdplug`)
  await writeFile(join(dir, 'manifest.json'), JSON.stringify(manifest))
  await writeFile(artifact, zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)) }))
  return { dir, artifact }
}

async function exists(path) {
  return access(path).then(() => true, () => false)
}

async function startServer(mode) {
  const uploads = []
  const logouts = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/api/login') return new Response('ok', { headers: { 'set-cookie': 'studio=test; Path=/' } })
      if (pathname === '/api/logout') {
        logouts.push(request.headers.get('cookie'))
        return new Response('ok')
      }
      if (pathname !== '/api/upload') return new Response('not found', { status: 404 })
      if (mode === 'fail') return new Response(JSON.stringify({ error: 'storage unavailable' }), { status: 500 })
      const bytes = new Uint8Array(await request.arrayBuffer())
      uploads.push({ bytes, sha256: request.headers.get('x-artifact-sha256') })
      const sha256 = mode === 'mismatch' ? '0'.repeat(64) : createHash('sha256').update(bytes).digest('hex')
      return Response.json({ id: manifest.id, version: manifest.version, sha256 })
    },
  })
  return { server, uploads, logouts }
}

async function runDeploy(dir, server) {
  const proc = Bun.spawn(['bun', deployScript], {
    cwd: dir,
    env: { PATH: process.env.PATH, HOME: process.env.HOME, STD_STUDIO_URL: `http://127.0.0.1:${server.port}/`, STD_STUDIO_PASSWORD: 'test-password' },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [stdout, stderr, exitCode] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited])
  return { stdout, stderr, exitCode }
}

test('部署成功后删除本地 .stdplug 制品', async () => {
  const { dir, artifact } = await makeProject()
  const original = await readFile(artifact)
  const { server, uploads, logouts } = await startServer('ok')
  try {
    const result = await runDeploy(dir, server)
    expect(result.exitCode).toBe(0)
    expect(await exists(artifact)).toBe(false)
    expect(uploads).toHaveLength(1)
    expect(uploads[0].bytes).toEqual(original)
    expect(JSON.parse(result.stdout)).toEqual({
      target: `http://127.0.0.1:${server.port}`,
      id: manifest.id,
      version: manifest.version,
      sha256: createHash('sha256').update(original).digest('hex'),
    })
    expect(logouts).toEqual(['studio=test'])
  } finally {
    server.stop(true)
    await rm(dir, { recursive: true, force: true })
  }
})

test('入库回执不匹配时保留制品并失败', async () => {
  const { dir, artifact } = await makeProject()
  const { server } = await startServer('mismatch')
  try {
    const result = await runDeploy(dir, server)
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('底座入库回执不匹配')
    expect(await exists(artifact)).toBe(true)
  } finally {
    server.stop(true)
    await rm(dir, { recursive: true, force: true })
  }
})

test('上传失败时保留制品并失败', async () => {
  const { dir, artifact } = await makeProject()
  const { server } = await startServer('fail')
  try {
    const result = await runDeploy(dir, server)
    expect(result.exitCode).toBe(1)
    expect(result.stderr).toContain('upload 失败 HTTP 500')
    expect(await exists(artifact)).toBe(true)
  } finally {
    server.stop(true)
    await rm(dir, { recursive: true, force: true })
  }
})
