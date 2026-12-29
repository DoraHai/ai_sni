import { isGsnipersGeoTestIdentity } from '../utils/geoDemoIdentity.js'

const root = '/api/v1/geo/'
const inventory = ['optimization-businesses', 'optimization-units', 'prompts']

// Load only authorized summaries; fetch a master copy on first open, never on list.
function articleReader(read, token, ensureCurrent) {
  let loading
  const details = new Map()
  const endpoint = root + 'content-tasks'
  async function load(handle) {
    const rows = new Map()
    let offset = 0
    do {
      ensureCurrent()
      const page = await read(endpoint, token, {limit: 100, offset})
      ensureCurrent()
      if (!Array.isArray(page.items)) throw new Error('文章列表读取失败')
      for (const row of page.items) {
        if (row.tenant_id !== 15 || !Number.isSafeInteger(row.id)) throw new Error('文章归属校验失败')
        rows.set(row.id, row)
      }
      offset += page.items.length
      if (!page.items.length || offset >= page.total || page.items.length < 100) break
    } while (true)
    handle.seedArticles([...rows.values()])
  }
  return async (handle, path) => {
    if (!loading) loading = load(handle).catch(error => { loading = null; throw error })
    await loading
    const match = /^content-tasks\/(\d+)(?:\/|$)/.exec(path)
    if (!match) return
    const id = Number(match[1])
    if (!handle.needsArticle(id)) return
    if (!details.has(id)) {
      ensureCurrent()
      const pending = read(endpoint + '/' + id, token).then(row => {
        ensureCurrent()
        if (row.id !== id || row.tenant_id !== 15) throw new Error('文章归属校验失败')
        handle.loadArticle(row)
      }).finally(() => details.delete(id))
      details.set(id, pending)
    }
    await details.get(id)
  }
}

// Installed only by the standalone GEO application. All simulated requests terminate
// here, including unknown operations. Never forward a caller's URL or body to seed data.
export function testWorkspaceInterceptor(session, read) {
  let workspace
  let owner
  return config => {
    if (owner !== session.token || !isGsnipersGeoTestIdentity(session.user, session.tenantId)) {
      workspace = null
      owner = session.token
    }
    const url = config.url || ''
    if (!url.startsWith(root) || !isGsnipersGeoTestIdentity(session.user, session.tenantId)) return config
    const path = url.slice(root.length).split('?')[0]
    if (path === 'tenants' && config.method === 'get') return config
    const token = session.token
    const ensureCurrent = () => {
      if (!token || token !== session.token || !isGsnipersGeoTestIdentity(session.user, session.tenantId))
        throw new Error('登录状态已变化，请刷新')
    }
    config.adapter = async request => {
      ensureCurrent()
      const query = request.params || {}
      const body = typeof request.data === 'string' ? JSON.parse(request.data) : request.data || {}
      for (const id of [query.tenant_id, body.tenant_id, new URLSearchParams(url.split('?')[1]).get('tenant_id')]) {
        if (id != null && Number(id) !== 15) throw new Error('测试工作台不支持跨客户操作')
      }
      if (!workspace) {
        const pending = import('../utils/gsnipersWorkspace.mjs').then(async ({ createWorkspace }) => {
          ensureCurrent()
          const rows = await Promise.all(inventory.map(async key => {
            const result = await read(root + key, token)
            if (!Array.isArray(result.items)) throw new Error('读取提问配置失败')
            return [key, result.items]
          }))
          ensureCurrent()
          return { handle: createWorkspace(Object.fromEntries(rows)), articles: articleReader(read, token, ensureCurrent) }
        })
        workspace = pending
        pending.catch(() => { if (workspace === pending) workspace = null })
      }
      const { handle, articles } = await workspace
      ensureCurrent()
      if (path === 'content-stats' || path === 'content-tasks' || path.startsWith('content-tasks/')) {
        await articles(handle, path)
      }
      ensureCurrent()
      const data = handle(path, request.method, query, body)
      return { config: request, data: structuredClone(data), headers: {}, status: 200, statusText: 'OK' }
    }
    return config
  }
}
