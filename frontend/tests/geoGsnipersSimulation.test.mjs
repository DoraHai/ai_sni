import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isGsnipersGeoTestIdentity } from '../src/utils/geoDemoIdentity.js'
import { beijingToday, simulatedEngineRates, testTrendDays } from '../src/utils/gsnipersGeoScenario.mjs'

test('only the Gsnipers test sign-in in tenant 15 enters the simulation', () => {
  const testUser = {username: 'gsnipers-test-customer', tenant_id: 15}
  assert(isGsnipersGeoTestIdentity(testUser, 15))
  assert(!isGsnipersGeoTestIdentity(testUser, 16))
  assert(!isGsnipersGeoTestIdentity({...testUser, tenant_id: 16}, 15))
  assert(!isGsnipersGeoTestIdentity({username: 'another-gsnipers-user', tenant_id: 15}, 15))
  assert(!isGsnipersGeoTestIdentity(null, 15))
})

test('the daily series continues the customer workbench values on the Beijing date', () => {
  assert.equal(beijingToday(new Date('2026-11-18T16:00:00Z')), '2026-11-19')
  const days = testTrendDays('2026-11-19')
  assert.deepEqual(days.slice(-2), [
    {date: '2026-11-18', mention_rate: 68.7},
    {date: '2026-11-19', mention_rate: 69.6},
  ])
  const engines = simulatedEngineRates(days.slice(-1))
  assert.equal(engines.length, 8)
  assert.equal(Math.round(engines.reduce((total, engine) => total + engine.rate, 0) * 10 / 8) / 10, 69.6)
})

import { testWorkspaceInterceptor } from '../src/api/gsnipersAdapter.js'
import { avgRecommendRank, sentimentShare, visibilityScore } from '../src/utils/geoSnapshotSummary.js'
import { createWorkspace } from '../src/utils/gsnipersWorkspace.mjs'

const inventory = {
  'optimization-businesses': [{id:1,name:'Business'}],
  'optimization-units': [{id:2,business_id:1,name:'Keyword'}],
  prompts: [{id:3,question:'Original',unit_id:2},{id:4,question:'Paused',unit_id:2,status:'archived'}],
}

test('native routes and read-only inventory are isolated to the exact signed-in account',async () => {
  const shell = readFileSync(new URL('../src/views/geo/GeoWorkspaceShell.vue',import.meta.url),'utf8')
  assert.match(shell, /<router-view/)
  assert.doesNotMatch(shell, /GsnipersGeoSimulation/)
  const session = { token:'first', tenantId:15, user:{username:'gsnipers-test-customer',tenant_id:15} }
  const reads = []
  const intercept = testWorkspaceInterceptor(session, async url=>{
    reads.push(url)
    return {items:inventory[url.split('/').pop()]}
  })
  const send = async (path,method='get',data={})=>{
    const config = intercept({url:'/api/v1/geo/'+path,method,data:JSON.stringify(data)})
    return (await config.adapter(config)).data
  }
  await Promise.all([send('prompts'),send('citation-insights')])
  assert.deepEqual(reads,Object.keys(inventory).map(key=>'/api/v1/geo/'+key))
  await send('optimization-units/2','patch',{status:'deleted'})
  assert.deepEqual((await send('prompts')).items,[])
  assert.equal(inventory.prompts.length,2)
  await assert.rejects(send('prompts','post',{tenant_id:16}),/跨客户/)
  await assert.rejects(send('unknown','post'),/未发送/)
  const stale = intercept({url:'/api/v1/geo/prompts',method:'post'})
  session.token='second'
  await assert.rejects(stale.adapter(stale),/登录状态/)
  assert.deepEqual((await send('prompts')).items,inventory.prompts)
  session.user.username='other'
  assert.equal(intercept({url:'/api/v1/geo/prompts',method:'post'}).adapter,undefined)
  session.user.username='gsnipers-test-customer'
  session.tenantId=16
  assert.equal(intercept({url:'/api/v1/geo/prompts',method:'post'}).adapter,undefined)
})

test('daily dashboard, citations, patrol, reports and publishing use the local workspace',()=>{
  const handle = createWorkspace(inventory)
  const call = (path,method='get',params={},body={})=>handle(path,method,params,body)
  const dates = {date_from:'2026-11-18',date_to:'2026-11-19'}
  assert.deepEqual(call('daily-metrics','get',dates).items.map(d=>Math.round(d.brand_mention_rate*1000)),[687,696])
  const cite = call('citation-insights','get',dates)
  assert.equal(cite.items.reduce((sum,r)=>sum+r.cite_count,0),cite.snapshots_with_citations)
  assert.equal(call('reports/mention-trends','get',dates).total,16)
  const {run} = call('visibility-patrol/runs','post')
  assert.equal(call('visibility-patrol/runs/'+run.id).status,'succeeded')
  assert.equal(run.total,8)
  assert.equal(call('prompts','get',{business_id:1}).total,2)
  const task = call('content-tasks','post',{}, {title:'test'})
  assert.ok(call('content-tasks/'+task.id+'/generate','post').article.body_markdown)
  call('content-tasks/'+task.id+'/push','post')
  assert.equal(call('distribution/v2/publication-groups','get',{scope_id:3}).items[0].title,'test')
})

test('Gsnipers dashboard and question rows use the same full Beijing period', () => {
  const handle = createWorkspace({
    ...inventory, prompts: Array.from({length:7}, (_,id) => ({id:id+80,unit_id:2,status:'active'})),
  })
  for (const [start,total,mentions,positive] of [
    ['2026-12-16',784,566,402], ['2026-12-23',392,287,206],
  ]) {
    const range = {date_from:start, date_to:'2026-12-29'}
    const {items} = handle('answer-snapshots','get',range,{})
    assert.equal(items.length,total)
    assert.equal(items.filter(row=>row.mentions_brand).length,mentions)
    assert.equal(items.filter(row=>row.sentiment === 'positive').length,positive)
    assert.equal(items.filter(row=>row.prompt_id === 80).length,total/7)
  }
})

test('existing Gsnipers articles are scoped, paginated, and edited only on local copies', async () => {
  const session = { token:'test',tenantId:15,user:{username:'gsnipers-test-customer',tenant_id:15} }
  const rows = Array.from({length:101},(_,i)=>({id:i+1,tenant_id:15,prompt_id:3,title:'Article '+(i+1),
    status:i===100?'published':'editing', customer_readiness:{review_status:'none'}}))
  const article = {body_markdown:'Uploaded master'}
  const reads = []
  const intercept = testWorkspaceInterceptor(session,async(url,token,page)=>{
    reads.push(url)
    if (url.endsWith('/content-tasks')) return {items:rows.slice(page.offset,page.offset+page.limit),total:101}
    if (url.endsWith('/content-tasks/101')) return {...rows[100],article}
    if (url.endsWith('/content-tasks/100')) return {...rows[99],tenant_id:16}
    return {items:inventory[url.split('/').pop()]}
  })
  const request = async (suffix='',method='get',params={},data={})=>{
    const config=intercept({url:'/api/v1/geo/content-tasks'+suffix,method,params,data})
    return (await config.adapter(config)).data
  }
  const page = await request('','get',{limit:20,offset:100})
  assert.equal(page.total,101)
  assert.equal(page.items.length,1)
  assert.equal(page.items[0].prompt_question,'Original')
  assert.equal(page.workbench_counts.polish,100)
  assert.equal(page.workbench_counts.published,1)
  assert.equal((await request('','get',{workbench_tab:'published',q:'Article 101'})).total,1)
  assert.equal((await request('/101')).article.body_markdown,'Uploaded master')
  await request('/101/article','put',{}, {body_markdown:'Local edit'})
  assert.equal((await request('/101')).article.body_markdown,'Local edit')
  assert.equal(article.body_markdown,'Uploaded master')
  await request('/101','delete')
  assert.equal((await request()).total,100)
  assert.equal(rows.length,101)
  await assert.rejects(request('/100'),/归属/)
  await assert.rejects(request('/999'),/未找到/)
  assert.equal(reads.filter(path=>path.endsWith('/101')).length,1)
  assert(!reads.some(path=>path.endsWith('/999')))
})

test('Gsnipers simulated sentiment and improving dashboard metrics come from the same answers', () => {
  const handle = createWorkspace({
    ...inventory, prompts: Array.from({length:7}, (_,id) => ({id:id+80,unit_id:2,status:'active'})),
  })
  const mentions = rows => rows.filter(row => row.mentions_brand).length
  let previous = []
  for (const days of [7,14,30]) {
    const {items} = handle('answer-snapshots','get',{days,date_to:'2026-12-29'},{})
    assert.deepEqual(items.slice(0,previous.length),previous)
    previous = items
    assert.equal((sentimentShare(items).negative * 100).toFixed(1),'2.3')
    const size = Math.floor(days/2) * 56
    const cur = items.slice(0,size)
    const prev = items.slice(-size)
    assert.ok(mentions(cur) > mentions(prev))
    assert.ok(visibilityScore(cur) > visibilityScore(prev))
    assert.ok(avgRecommendRank(prev) - avgRecommendRank(cur) >= 0.05)
    assert.ok(sentimentShare(cur).positive > sentimentShare(prev).positive)
  }
})
