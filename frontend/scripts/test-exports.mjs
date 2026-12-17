import assert from 'node:assert/strict'
import { createServer } from 'vite'

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true },
  appType: 'custom',
})

try {
  const { apiClient } = await server.ssrLoadModule('/src/services/api/client.ts')
  const { downloadReport } = await server.ssrLoadModule('/src/services/api/reports.ts')
  const { exportAuditLogs } = await server.ssrLoadModule('/src/services/api/auditLogs.ts')
  const { saveCsv } = await server.ssrLoadModule('/src/services/reports/csv.ts')
  const requests = []
  apiClient.defaults.adapter = async (config) => {
    requests.push(config)
    return {
      data: new Blob(['export']),
      status: 200,
      statusText: 'OK',
      headers: {},
      config,
    }
  }
  const blobs = []
  const downloads = []
  const revokeObjectURL = URL.revokeObjectURL
  const createObjectURL = URL.createObjectURL
  URL.createObjectURL = (blob) => {
    blobs.push(blob)
    return `blob:test-${blobs.length}`
  }
  URL.revokeObjectURL = () => {}
  globalThis.window = { setTimeout: () => 1 }
  globalThis.document = {
    body: { appendChild: () => {} },
    createElement: () => ({
      click() { downloads.push(this.download) },
      remove() {},
    }),
  }
  try {
    for (const format of ['csv', 'xlsx', 'pdf']) {
      await downloadReport('current-stock', {}, format)
      const request = requests.at(-1)
      assert.equal(request.params.format, format)
      assert.equal(request.params.export_all, true)
      assert.equal(Object.values(request.params).includes(''), false)
      assert.equal(downloads.at(-1), `current-stock.${format}`)
    }
    await downloadReport('stock-movements', { startDate: '2026-01-01' }, 'csv')
    assert.equal(requests.at(-1).params.start_date, '2026-01-01')
    await exportAuditLogs({ module: 'test' })
    assert.deepEqual(requests.at(-1).params, {
      module: 'test',
      format: 'csv',
      export_all: true,
    })
    apiClient.defaults.adapter = async (config) => {
      throw Object.assign(new Error('Request failed'), {
        isAxiosError: true,
        config,
        response: {
          status: 422,
          data: new Blob([JSON.stringify({ error: { code: 'INVALID_REPORT_FILTER', message: 'Invalid report filter.' } })]),
        },
      })
    }
    await assert.rejects(
      downloadReport('current-stock', {}, 'pdf'),
      (error) => error.message === 'Invalid report filter.' && error.code === 'INVALID_REPORT_FILTER',
    )
    saveCsv('test.csv', ['Name', 'Value'], [['  =2+2', 'line 1\nline "2"'], ['ok', -3]])
    assert.deepEqual([...new Uint8Array(await blobs.at(-1).arrayBuffer()).slice(0, 3)], [0xef, 0xbb, 0xbf])
    assert.equal(
      await blobs.at(-1).text(),
      '"Name","Value"\r\n"\'  =2+2","line 1\nline ""2"""\r\n"ok","-3"',
    )
    assert.equal(downloads.at(-1), 'test.csv')
  } finally {
    URL.createObjectURL = createObjectURL
    URL.revokeObjectURL = revokeObjectURL
    delete globalThis.window
    delete globalThis.document
  }
  console.log('Export client checks passed.')
} finally {
  await server.close()
}
