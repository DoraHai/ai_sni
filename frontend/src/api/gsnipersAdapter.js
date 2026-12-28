import { isGsnipersGeoTestIdentity } from '../utils/geoDemoIdentity.js'

const root = '/api/v1/geo/'
const inventory = ['optimization-businesses', 'optimization-units', 'prompts']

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
          return createWorkspace(Object.fromEntries(rows))
        })
        workspace = pending
        pending.catch(() => { if (workspace === pending) workspace = null })
      }
      const handle = await workspace
      ensureCurrent()
      const data = handle(path, request.method, query, body)
      return { config: request, data: structuredClone(data), headers: {}, status: 200, statusText: 'OK' }
    }
    return config
  }
}
