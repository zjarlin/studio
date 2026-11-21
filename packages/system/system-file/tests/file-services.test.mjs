import { expect, test } from 'bun:test'
import { createDecoratedContainer } from '@zjarlin/cordis-ext/frontend'
import { createRequestClient } from '@zjarlin/ui-kit/config/axios/transport.mjs'
import { HOST_REQUEST_CLIENT } from '@zjarlin/ui-kit/shared/http'
import { UploadFileApi } from '@zjarlin/ui-kit/shared/upload'
import { FileConfigService, FileLibraryService } from '../shared/index.ts'
import '../backend/di.ts'

function host(name, response) {
  const calls = []
  const container = createDecoratedContainer()
  const client = createRequestClient({
    mode: 'api',
    apiBase: `https://${name}.invalid`,
    session: () => ({}),
    fetcher: async (url, options) => {
      calls.push({ url: new URL(url), ...options })
      return Response.json({ code: 0, data: response })
    }
  })
  container.bind(HOST_REQUEST_CLIENT).toConstantValue(client)
  return { container, calls }
}

test('single upload preserves binary and optional fields on the wire', async () => {
  const { container, calls } = host('upload', '/stored/reading.bin')
  const upload = container.get(UploadFileApi)
  const file = new File([Uint8Array.of(0, 255)], 'reading.bin')
  const response = await upload.updateFile({ file, directory: 'reports', keepOriginalName: false })
  expect(response).toEqual({ code: 0, data: '/stored/reading.bin' })
  const [call] = calls
  expect(call.url.pathname).toBe('/infra/file/upload')
  expect(call.method).toBe('POST')
  expect(call.body).toBeInstanceOf(FormData)
  expect(call.headers.has('Content-Type')).toBe(false)
  const sent = call.body.get('file')
  expect(sent.name).toBe(file.name)
  expect(new Uint8Array(await sent.arrayBuffer())).toEqual(Uint8Array.of(0, 255))
  expect(call.body.get('directory')).toBe('reports')
  expect(call.body.get('keepOriginalName')).toBe('false')
  await upload.updateFile({ file })
  expect([...calls[1].body.keys()]).toEqual(['file'])
})

test('presign and record creation preserve the direct-upload protocol', async () => {
  const ticket = { configId: 1, path: 'a b', url: '/a%20b', uploadUrl: '/upload/a%20b' }
  const { container, calls } = host('direct', ticket)
  const upload = container.get(UploadFileApi)
  expect(await upload.getFilePresignedUrl('a b', 'reports', false)).toEqual(ticket)
  expect(calls[0].url.pathname).toBe('/infra/file/presigned-url')
  expect(Object.fromEntries(calls[0].url.searchParams)).toEqual({ name: 'a b', directory: 'reports', keepOriginalName: 'false' })
  const record = { configId: ticket.configId, url: ticket.url, path: ticket.path, name: 'a b', size: 12, type: 'text/plain' }
  await upload.createFile(record)
  expect(calls[1].method).toBe('POST')
  expect(calls[1].url.pathname).toBe('/infra/file/create')
  expect(JSON.parse(calls[1].body)).toEqual(record)
})

test('folder uploads retain repeated fields and relative paths', async () => {
  const { container, calls } = host('library', [])
  const folder = new FormData()
  for (const name of ['a.txt', 'b.txt']) {
    folder.append('files', new File([name], name))
    folder.append('relativePaths', `dir/${name}`)
  }
  await container.get(FileLibraryService).uploadFolder(folder)
  expect(calls[0].url.pathname).toBe('/infra/file/upload-folder')
  expect(calls[0].body).toBe(folder)
})

test('separate hosts resolve their own file and storage services', async () => {
  const first = host('first', true)
  const second = host('second', '/test.txt')
  const library = first.container.get(FileLibraryService)
  expect(first.container.get(FileLibraryService)).toBe(library)
  expect(second.container.get(FileLibraryService)).not.toBe(library)
  await library.deleteFileList([1, '9007199254740993'])
  expect(first.calls[0].method).toBe('DELETE')
  expect(first.calls[0].url.href).toBe('https://first.invalid/infra/file/delete-list?ids=1%2C9007199254740993')
  expect(second.calls).toHaveLength(0)
  expect(await second.container.get(FileConfigService).testFileConfig('9007199254740994')).toBe('/test.txt')
  expect(second.calls[0].url.href).toBe('https://second.invalid/infra/file-config/test?id=9007199254740994')
  expect(first.calls).toHaveLength(1)
})
