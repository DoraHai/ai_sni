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

test('the simulation replaces the live router outlet and implements local actions', () => {
  const source = path => readFileSync(new URL(path, import.meta.url), 'utf8')
  const shell = source('../src/views/geo/GeoWorkspaceShell.vue')
  const view = source('../src/views/geo/GsnipersGeoSimulation.vue')
  assert.match(shell, /<GsnipersGeoSimulation v-if="isGsnipersTest"[^>]+>\s*<router-view v-else/)
  assert.match(view, /@click="refreshDetection"/)
  assert.match(view, /@click="generateReport"/)
  const imports = [...view.matchAll(/import\s*\{([^}]+)\}\s*from ['"][^'"]*\/api\/[^'"]+['"]/g)]
  assert.deepEqual(imports.flatMap(([, names]) => names.split(',').map(name => name.trim())), [
    'listGeoBusinesses', 'listGeoPrompts', 'listGeoUnits',
  ])
  assert.match(view, /listGeoPrompts\(tenant, \{\}\)/)
  assert.doesNotMatch(view, /fetch\(/)
})
