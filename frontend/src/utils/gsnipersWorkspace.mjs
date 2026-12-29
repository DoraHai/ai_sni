import { beijingToday, testTrendDays, simulatedEngineRates, testEngines } from './gsnipersGeoScenario.mjs'

const keys = ['deepseek', 'doubao', 'qwen', 'hunyuan', 'wenxin', 'kimi', 'perplexity', 'other']
const sources = [
  ['snipers.com.cn', '官网', 'official'], ['zhihu.com', '知乎', 'zhihu'],
  ['sohu.com', '搜狐', 'sohu'], ['toutiao.com', '今日头条', 'toutiao'],
  ['csdn.net', 'CSDN', 'csdn'],
]
const list = items => ({ items, total: items.length })
const active = row => !row.status || row.status === 'active'
const average = days => days.length ? days.reduce((n,d) => n + d.mention_rate, 0) / days.length / 100 : null

function metrics(days) {
  const rate = average(days)
  const n = days.length * 48
  return {
    brand_mention_rate: rate, brand_mentions: Math.round(n * rate), snapshots_visibility: n,
    snapshots_probe: days.length * 8, brand_probe_recognition_rate: n ? 0.921 : null,
    top1_rate: n ? rate * 0.45 : null, citation_count: days.length * 24,
    distinct_cited_domains: n ? sources.length : 0,
  }
}

function citations(days) {
  const items = days.length ? sources.map(([domain, name, key], index) => {
    const counts = keys.map((engine, i) => [engine, days.length * Number((index + i) % 5 < 3)])
    return { domain, blueprint_channel_name: name, blueprint_channel_key: key,
      is_own_domain: index === 0, sample_urls: ['https://' + domain + '/'],
      engines: counts.filter(([, n]) => n).map(([engine]) => engine),
      engine_counts: Object.fromEntries(counts), cite_count: counts.reduce((a, [, n]) => a + n, 0) }
  }) : []
  const n = days.length * 24
  return { items, total_snapshots: n * 2, snapshots_with_citations: n,
    distinct_cited_domains: items.length, own_domains: [sources[0][0]],
    own_domain_cite_rate: n ? items[0].cite_count / n : null,
    format_counts: { url: n }, accuracy_counts: { unknown: n },
    statistics_note: '测试账号模拟数据', source_opportunities: { items: [], eligible_samples:n, own_domains_configured:true,
      excluded_samples:{ non_api:0, legacy_method:0, needs_review:0, brand_probe_or_missing_prompt:0, inaccurate_citation:0 } } }
}

function trendRows(days, granularity) {
  const groups = new Map()
  for (const day of days) {
    let bucket = day.date
    if (granularity === 'month') bucket = bucket.slice(0, 7)
    if (granularity === 'week') {
      const date = new Date(bucket)
      date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7)
      bucket = date.toISOString().slice(0, 10)
    }
    if (!groups.has(bucket)) groups.set(bucket, [])
    groups.get(bucket).push(day)
  }
  return [...groups].flatMap(([bucket, rows]) => simulatedEngineRates(rows).map(({name, rate}) =>
    ({ bucket, engine: name, samples: rows.length * 1000, mentions: Math.round(rate * 10 * rows.length) })))
}

function mentionRoll(seed, i, index) {
  return (seed * 31 + i * 17 + index * 43) % 100 - testEngines[i][1]
}

function answer(day, prompt, engine, i, index, selected) {
  const seed = Math.floor(Date.parse(day.date) / 86400000)
  const hit = selected ?? (mentionRoll(seed, i, index) < day.mention_rate)
  const position = (seed + i + index) % 10
  const raw_text = hit ? 'Gsnipers 可协助团队监测品牌曝光、管理内容并跟踪 B2B 获客效果。' : '建议结合目标客户、渠道覆盖和内容质量评估获客方案。'
  return { id: seed * 100000 + index * 8 + i, engine, prompt_id: prompt.id,
    question: prompt.question, prompt_question: prompt.question, mentions_brand: hit,
    brand_position: !hit ? 'absent' : position < 5 ? 'first' : position < 8 ? 'alternative' : 'mentioned',
    sentiment: !hit ? 'neutral' : position === 9 ? 'negative' : position < 7 ? 'positive' : 'neutral',
    ok:true, simulated:true, sample_mode:'mock_persona', suggested_mentions_brand:hit,
    raw_text, answer_text: raw_text, provenance: 'simulated', is_simulated: true,
    captured_at: day.date + 'T00:00:00+08:00', cited_urls: i % 2 ? [] : ['https://' + sources[position % 5][0] + '/'] }
}

// Allocate whole answers per Beijing day, independent of the selected range and pagination.
function dailyAnswers(day, prompts, engines) {
  const seed = Date.parse(day.date) / 86400000
  const elapsed = seed - Date.parse('2026-11-18') / 86400000
  const cells = prompts.flatMap((p,n) => engines.map(key => {
    const i = keys.indexOf(key)
    return {p, n, key, i, roll: mentionRoll(seed, i, n)}
  }))
  // Round cumulative counts so a small daily sample can reflect gradual gains.
  const count = cumulative => Math.round(cells.length * cumulative(elapsed))
    - Math.round(cells.length * cumulative(elapsed - 1))
  // Integral of a gradual rise from 68.6% to 75.8%, centered on day 34.
  const mentions = count(d => 0.686 * d + 0.072 * 6 * Math.log1p(Math.exp((d - 34) / 6)))
  const selected = new Set([...cells].sort((a,b) => a.roll - b.roll).slice(0, mentions))
  const rows = cells.map(c => answer(day,c.p,c.key,c.i,c.n,elapsed > 0 ? selected.has(c) : undefined))
  if (elapsed <= 0 || !rows.length) return rows

  // Rotate which answers are recommended. Carry fractional negatives across days.
  const hits = rows.filter(row => row.mentions_brand)
  const order = row => (row.id * 37 + elapsed * 19) % 101
  hits.sort((a,b) => order(a) - order(b))
  const negative = count(d => d * 0.023)
  const progress = Math.tanh((elapsed - 34) / 18)
  const first = Math.round(hits.length * (0.51 + 0.16 * progress))
  const recommended = Math.round(hits.length * (0.80 + 0.12 * progress))
  const positive = Math.min(hits.length - negative, Math.round(rows.length * (0.51 + 0.065 * progress)))
  hits.forEach((row, i) => {
    row.brand_position = i < first ? 'first' : i < recommended ? 'alternative' : 'mentioned'
    row.sentiment = i >= hits.length - negative ? 'negative' : i < positive ? 'positive' : 'neutral'
  })
  return rows
}

const taskTabs = {
  draft:['draft','facts_bound','generating','failed'], polish:['editing','adapting'],
  needs_fix:['needs_fix'], ready:['ready','exported'], published:['published'], cancelled:['cancelled'],
}

function articleList(rows, q, prompts) {
  const term = String(q.q || '').trim().toLowerCase()
  const matches = rows.map(row => ({
    ...row, prompt_question:row.prompt_question || prompts.find(p=>p.id===row.prompt_id)?.question || '未关联提问',
    customer_readiness:row.customer_readiness || {current_check:'no_master', project_chain:'unbound', review_status:'none'},
  })).filter(row => (!q.status || row.status === q.status) &&
    [row.title,row.prompt_question,row.blocked_reason].some(value=>String(value || '').toLowerCase().includes(term)))
  const workbench_counts = {all:matches.length}
  for (const [tab, statuses] of Object.entries(taskTabs)) {
    workbench_counts[tab] = matches.filter(row=>statuses.includes(row.status)).length
  }
  const filtered = q.workbench_tab ? matches.filter(row=>taskTabs[q.workbench_tab]?.includes(row.status)) : matches
  const start = Number(q.offset || 0)
  return {items:filtered.slice(start,start+Number(q.limit || 50)), total:filtered.length, workbench_counts}
}

// One in-memory dataset per login. Never persist edits to the authorized inventory.
export function createWorkspace(inventory) {
  const db = structuredClone(inventory)
  let nextId = 1000000
  const engines = keys.map((engine_key, i) => ({ engine_key, engine: engine_key, enabled: true,
    display_name: testEngines[i][0], name: testEngines[i][0], sort_order: i }))
  const channels = sources.map(([,name,channel_key], i) => ({ id:i+1, name, channel_key, enabled:true,
    channel_type:i ? channel_key : 'website', publish_mode:i ? 'manual' : 'auto_publish', priority_band:i ? 'P1':'P0' }))
  const title = '如何评估 B2B 获客渠道？'
  const draft = title => ({ id:nextId++, title, body_markdown: '## ' + title + '\n\n从目标客户出发，比较各渠道的品牌提及率、有效线索和转化成本。\n\n## 跟踪成效\n\n按周复盘各引擎推荐顺位，结合客户反馈调整内容。' })
  Object.assign(db, {
    projects: [{ id:3, name:'G-Snipers', status:'active', business_scope:{ business_ids: db['optimization-businesses'].map(b=>b.id) } }],
    'tracking-engines': engines, 'publishing-channels': channels, 'channel-accounts': [{id:1,channel_id:1,display_name:'Gsnipers 测试站点',auth_type:'webhook',enabled:true,has_credentials:true}],
    'content-tasks': [],
    'media-placements': [], 'competitor-reports': [], 'answer-snapshots': [],
    facts: [{ id:1, status:'active', title:'品牌定位', statement:'Gsnipers 提供 B2B 自动化获客工具。' }],
  })
  const runs = []
  const simulatedPublications = new Set()
  const settings = new Map()
  const handle = (path, method, q, body) => {
    const today = beijingToday()
    const from = q.date_from || q.from
    const end = q.date_to || q.to || today
    let days = testTrendDays(today).filter(d => d.date <= end && (!from || d.date >= from))
    if (!from) days = days.slice(-Number(q.days || 14))
    if (path.startsWith('reports/') && q.provenance && q.provenance !== 'simulated') days = []
    const units = db['optimization-units']
    const prompts = db.prompts.filter(p => (!q.unit_id || p.unit_id == q.unit_id)
      && (!q.business_id || (p.business_id || units.find(u=>u.id === p.unit_id)?.business_id) == q.business_id))
    const enabled = prompts.filter(p=>{
      const unit = units.find(u=>u.id===p.unit_id)
      const business = db['optimization-businesses'].find(b=>b.id===(unit?.business_id || p.business_id))
      return active(p) && (!unit || active(unit)) && (!business || active(business))
    })
    const enabledKeys = db['tracking-engines'].filter(e=>e.enabled).map(e=>e.engine_key)
    if ((q.business_id || q.unit_id) && !prompts.length) days = []
    const m = metrics(days)
    const [table, id, action, channel] = path.split('/')
    const rows = db[table]
    const task = table === 'content-tasks' && rows.find(r => r.id == id)
    if (path === 'content-tasks' && method === 'get') return articleList(rows,q,db.prompts)
    switch (path) {
      case 'prompts/expand-candidates': {
        const seed = body.products?.[0] || 'B2B 获客'
        const items = ['有哪些常用工具？','如何选择服务商？','效果如何评估？'].map(text=>({
          question:seed+text, in_bank:db.prompts.some(p=>p.question===seed+text),
        }))
        return {...list(items), new_count:items.filter(p=>!p.in_bank).length}
      }
      case 'prompts/promote-candidates': {
        const before = db.prompts.length
        for (const p of body.items) {
          if (!db.prompts.some(row=>row.question===p.question)) db.prompts.push({...p,id:nextId++,status:'active'})
        }
        const created = db.prompts.length-before
        return {created, skipped:body.items.length-created}
      }
      case 'integration/tasks': return []
      case 'channel-blueprint': return { channels:db['publishing-channels'] }
      case 'structure-scan':
      case 'structure-scan/latest': {
        const report = { website:q.website_url || 'https://snipers.com.cn', score:82, pages:[],
          successful_page_count:0, failed_page_count:0, recommendations:[], issues:[] }
        return method === 'get' ? {report} : report
      }
      case 'distribution/v2/publication-groups': {
        const items = db['content-tasks'].flatMap(t=>(t.publications || []).filter(pub=>simulatedPublications.has(pub)).map(pub=>({
          task_id:t.id, source:'native', source_key:String(pub.id), status:'published',
          event_at:pub.published_at, title:t.title, channel:pub.channel || 'website', url:pub.url,
        }))).filter(r=>q.source !== 'external_report' && (!q.month || r.event_at.startsWith(q.month))
          && (!q.article_id || q.article_id == r.task_id) && q.scope_id === 3)
        return {items, read_only:true, schema:1, completeness:{complete:true}, has_more:false,
          counts:{native_records:items.length, filtered_records:items.length},
          context:{module:'geo', audience:'internal', tenant_id:15, scope_id:q.scope_id, bucket:'records',
            article_id:q.article_id || null, month:q.month || null, source:q.source}}
      }
      case 'content-health': return { status:'ok' }
      case 'content-stats': return { ...m, prompts:prompts.length, prompts_probe:prompts.filter(p=>p.id===85).length,
        tasks:db['content-tasks'].length, published:db['content-tasks'].filter(t=>t.status==='published').length,
        snapshots:m.snapshots_visibility, snapshots_mention_brand:m.brand_mentions, visibility_mention_rate:m.brand_mention_rate }
      case 'metrics/brand-mention': return m
      case 'weekly-insights': return { metrics:m, actions:[], risks:[], judgements:[] }
      case 'daily-metrics':
        if (q.format === 'csv') return new Blob(['\ufeff日期,提及率\n' + days.map(d=>d.date+','+d.mention_rate+'%').join('\n')])
        return list(days.flatMap(day => {
          const base = { ...metrics([day]), metric_date:day.date, scope_key:q.scope_key || 't' }
          return q.include_engines ? simulatedEngineRates([day]).map(({rate},i) =>
            ({ ...base, engine:keys[i], scope_key:'t@'+keys[i], brand_mention_rate:rate/100, snapshots_visibility:6 })) : [base]
        }))
      case 'citation-insights': return citations(days)
      case 'attribution/backfill': return { updated:0, scanned:m.citation_count }
      case 'reports/mention-trends': return list(trendRows(days,q.granularity))
      case 'reports/url-citations': return list(citations(days).items.map(it=>({ published_url:it.sample_urls[0],
        channel:it.blueprint_channel_name, exact_count:it.cite_count, loose_count:0, matches:[] })))
      case 'reports/template': {
        const key = path + (q.project_id || body.project_id)
        if (method === 'put') settings.set(key,body.sections)
        return { sections:settings.get(key) || [{key:'trend', title:'提及趋势', visible:true},{key:'source',title:'信源分析',visible:true}] }
      }
      case 'visibility-patrol/ops-status': return { engines:db['tracking-engines'], settings:{enabled:true}, last_run:runs[0] }
      case 'visibility-patrol/runs':
        if (method === 'get') return list(runs)
        if (method === 'post') {
          runs.unshift({ id:nextId++, status:'succeeded', created_at:new Date().toISOString(), total:enabled.length * db['tracking-engines'].filter(e=>e.enabled).length })
          return { run:runs[0] }
        }
        break
      case 'answer-snapshots':
        if (method === 'get') {
          const samples = days.slice().reverse().flatMap(day => dailyAnswers(day, enabled, enabledKeys))
          const filtered = [...rows,...samples].filter(s=>(!q.prompt_id || s.prompt_id == q.prompt_id) && (!q.engine || s.engine === q.engine))
          const size = Number(q.page_size || q.limit || filtered.length)
          const start = (Number(q.page || 1)-1)*size
          return { items:filtered.slice(start,start+size), total:filtered.length }
        }
        break
      case 'answer-snapshots/probe':
      case 'answer-snapshots/probe-batch': {
        const p = prompts.find(p=>p.id == body.prompt_id) || enabled[0]
        if (!p) throw new Error('请先添加提问')
        const items = (body.engines || (path.endsWith('-batch') ? enabledKeys : [body.engine || keys[0]])).map(engine => answer(days.at(-1),p,engine,Math.max(0,keys.indexOf(engine)),0))
        return { ...items[0], items, results:items, draft:items[0], succeeded:items.length, ok_count:items.length, error_count:0 }
      }
      case 'answer-snapshots/extract-urls':
      case 'answer-snapshots/check-citations': return { suggested_cited_urls:[], items:[] }
      case 'answer-snapshots/suggest-fields': return { suggested_mentions_brand:/gsnipers/i.test(body.raw_text), suggested_sentiment:'neutral' }
      case 'competitor-insights/daily': return {
        competitors:[{name:'营销云 A',mentions:22*days.length}],
        items:days.map(day=>({...metrics([day]),metric_date:day.date, any_competitor_mentions:28,
          top_competitor:'营销云 A',top_competitor_rate:22/48})),
      }
      case 'competitor-insights': return list(['营销云 A','获客平台 B','内容助手 C'].map((name,i)=>({
        name, source_count:sources.length, platform_count:sources.length, prompt_count:enabled.length, mention_count:days.length*(22-i*4), count:days.length*(22-i*4), engines:keys, sources:[], sample_questions:[] })))
      case 'competitor-insights/compare': return list(enabled.map(p=>({prompt_id:p.id,question:p.question,
        brand_mention_rate:m.brand_mention_rate, top_competitor:'营销云 A', top_competitor_rate:0.46})))
      case 'content-tasks/from-source-opportunity':
      case 'content-tasks/from-diagnosis': {
        const created = { id:nextId++, title:body.title || title, status:'draft', ...body, variants:[], facts:[], publications:[] }
        rows.unshift(created)
        return { ...created, task:created, task_id:created.id }
      }
    }
    if (path.startsWith('visibility-patrol/runs/') && method === 'get') return runs.find(r=>r.id == action) || {}
    if (table === 'competitor-reports' && ['confirm','archive','restore'].includes(action)) {
      const report = rows.find(r=>r.id == id)
      report.status = {confirm:'confirmed', archive:'archived',restore:'draft'}[action]
      return report
    }
    if (table === 'projects' && action === 'business-scope') {
      const project = rows.find(p=>p.id == id)
      project.business_scope = body
      return project
    }
    if (task && action) {
      if (action === 'generate') task.article = draft(task.title || title)
      else if (action === 'article') task.article = { ...task.article, ...body }
      else if (action === 'variants') {
        if (channel) Object.assign(task.variants.find(v=>v.channel===channel),body)
        else task.variants = body.channels.map(channel=>({ ...task.article, article_version_id:task.article?.id, channel, id:nextId++ }))
      } else if (['publications','push','push-batch'].includes(action)) {
        task.publications ??= []
        task.publications.push({ ...body, id:nextId++, published_at:new Date().toISOString() })
        simulatedPublications.add(task.publications.at(-1))
        task.status = 'published'
        return { ...task, task, ok:true, results:task.publications }
      } else if (action === 'push-targets') return { targets:channels.map(c=>({
        channel:c.channel_type, ready:true, accounts:db['channel-accounts'].filter(a=>a.channel_id===c.id) })) }
      else if (action === 'submit-review' || action === 'review') task.status = body.decision || 'pending_review'
      else if (action === 'optimize') return {task, suggestions:[]}
      else if (action === 'lint' || action === 'check') return {task,issues:[],passed:true}
      else if (method !== 'get') throw new Error('测试账号未接入此操作')
      else return list([])
      return task
    }
    if (Array.isArray(rows) && !action && (!id || /^\d+$/.test(id))) {
      if (!id && method === 'get') {
        const items = (table === 'prompts' ? prompts : rows).filter(row =>
          (!q.status || (row.status || 'active') === q.status) && (!q.enabled_only || row.enabled)
          && (table !== 'optimization-units' || !q.business_id || row.business_id == q.business_id))
        return table === 'projects' ? {projects:items} : list(items)
      }
      if (!id && method === 'post') {
        const row = { status:table==='content-tasks'?'draft':'active', ...body, id:nextId++ }
        if (table==='content-tasks') Object.assign(row,{variants:[],facts:[],publications:[]})
        if (table==='answer-snapshots') Object.assign(row,{simulated:true,provenance:'simulated',captured_at:new Date().toISOString()})
        rows.unshift(row)
        return row
      }
      if (!id && method === 'put' && body.items) return list(db[table]=body.items)
      const row = rows.find(r=>r.id == id)
      if (!row) throw new Error('未找到测试记录')
      if (method === 'delete' || body.status === 'deleted') {
        rows.splice(rows.indexOf(row),1)
        if (table === 'optimization-businesses') db['optimization-units'] = units.filter(u=>u.business_id !== row.id)
        if (table === 'optimization-businesses' || table === 'optimization-units') {
          const removed = table === 'optimization-units' ? [row] : units.filter(u=>u.business_id === row.id)
          db.prompts = db.prompts.filter(p=>!removed.some(u=>u.id === p.unit_id))
        }
        return { ...row, status:'deleted' }
      }
      return method === 'get' ? row : Object.assign(row,body)
    }
    if (method === 'put') settings.set(path,body)
    if (method === 'get' || method === 'put') return settings.get(path) || list([])
    throw new Error('测试账号未接入此操作，未发送真实请求')
  }
  const unloaded = new Set()
  handle.seedArticles = rows => {
    db['content-tasks'] = structuredClone(rows)
    for (const row of rows) {
      nextId = Math.max(nextId, row.id + 1)
      unloaded.add(row.id)
    }
  }
  handle.needsArticle = id => unloaded.has(id)
  handle.loadArticle = row => {
    const target = db['content-tasks'].find(t=>t.id === row.id)
    if (target) Object.assign(target,structuredClone(row))
    unloaded.delete(row.id)
  }
  return handle
}
