import { describe, it, expect } from 'vitest'
import { insights, modelContext } from '../shared/insights'
import type { WorkspaceSnapshot } from '../shared/types'
import { StudioAgent } from './agent'
import { validateProvider } from './model'

const fixture = {
  meta: { today: '2026-12-13', dbPath: 'forbidden.sqlite' },
  settings: { workdays: [1, 2, 3, 4, 5] },
  people: [{ id: 'a', name: '测试人员', dailyCapacityMinutes: 480 }],
  projects: [
    {
      id: 'p',
      name: '保密手办',
      code: 'secret',
      notes: 'private',
      ownerId: 'a',
      status: '建模中',
      plannedMinutes: 1200,
      deadlineDate: '2026-12-19',
      images: [{ filename: 'image.png' }],
      items: [{ rounds: [{ sent: '2026-12-03', feedback: '' }] }]
    }
  ],
  allocations: [
    { personId: 'a', projectId: 'p', date: '2026-12-13', minutes: 60 },
    { personId: 'a', projectId: 'p', date: '2026-12-14', minutes: 300 },
    { personId: 'a', projectId: 'p', date: '2026-12-14', minutes: 240 }
  ]
} as unknown as WorkspaceSnapshot

describe('Assistant', () => {
  it('counts each person-day once, separates non-working time and never offsets overload with free time', () => {
    const r = insights(fixture)
    expect(r.summary).toMatchObject({
      dueSoon: 1,
      pendingReviews: 1,
      overloadDays: 2,
      availableMinutes: 1920
    })
    expect(r.overload.map((v) => v.overMinutes)).toEqual([60, 60])
    expect(r.rows[0].gapMinutes).toBe(600)
  })
  it('does not put user text, ids, attachment references or internal data in model statistics', () => {
    const body = JSON.stringify(modelContext(fixture))
    expect(body).not.toMatch(/测试人员|保密手办|secret|private|forbidden|image.png|"id"/)
    expect(body).toContain('availableMinutes')
  })
  it('accepts loopback or TLS, rejects plaintext remote endpoints and secrets in URLs', () => {
    const config = (endpoint: string) => validateProvider({ endpoint, model: 'test', key: '' })
    expect(config('http://127.0.0.1:1234/chat').model).toBe('test')
    expect(config('https://example.org/chat').model).toBe('test')
    for (const url of [
      'http://example.org',
      'https://foo:bar@example.org',
      'https://example.org/?key=x',
      'file:///test'
    ])
      expect(() => config(url)).toThrow()
  })
  it('limits MCP to authenticated read-only queries and revokes the previous token', async () => {
    const bridge = new StudioAgent(() => fixture)
    try {
      await bridge.start(0)
      const getHeaders = () => JSON.parse(bridge.config()).mcpServers.studio_planner.headers
      const auth = getHeaders()
      const post = (method: string, params = {}, headers = auth) =>
        fetch(bridge.url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...headers },
          body: JSON.stringify({ jsonrpc: '2.0', id: 7, method, params })
        })
      expect((await post('tools/list', {}, {})).status).toBe(401)
      expect((await post('tools/list', {}, { ...auth, Origin: 'https://example.org' })).status).toBe(403)
      expect((await post('tools/list', {}, { ...auth, 'mcp-protocol-version': 'invalid' })).status).toBe(400)
      const call = async (name: string, args = {}) =>
        (await post('tools/call', { name, arguments: args })).json()
      const result = await call('studio_projects', { query: '保密' })
      expect(result.result.structuredContent.items[0].name).toBe('保密手办')
      expect(JSON.stringify(result)).not.toMatch(/private|image.png|sqlite/)
      expect((await call('studio_projects', { limit: 51 })).error.code).toBe(-32602)
      expect((await call('studio_delete')).error.code).toBe(-32602)
      bridge.stop()
      expect(() => bridge.config()).toThrow()
      await bridge.start(0)
      expect((await post('tools/list')).status).toBe(401)
    } finally {
      bridge.stop()
    }
  })
})
