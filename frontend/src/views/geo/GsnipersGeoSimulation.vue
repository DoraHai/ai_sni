<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { listGeoBusinesses, listGeoPrompts, listGeoUnits } from '../../api/geoContent'
import { session } from '../../store/session'
import { isGsnipersGeoTestIdentity } from '../../utils/geoDemoIdentity'
import { GEO_WORKBENCH_NAV } from '../../utils/geoPrototypeNavigation'
import { beijingToday, simulatedEngineRates, testTrendDays } from '../../utils/gsnipersGeoScenario.mjs'

const route = useRoute()
const section = computed(() => route.path.split('/')[2])
const title = computed(() => GEO_WORKBENCH_NAV.flatMap(group => group.children)
  .find(item => item.path === '/geo/' + section.value)?.label || route.meta.title || 'GEO 模拟工作台')
const range = ref(14)
const today = ref(beijingToday())
let dayTimer
onMounted(() => {
  dayTimer = window.setInterval(() => { today.value = beijingToday() }, 60000)
  void loadQuestionInventory()
})
onUnmounted(() => {
  inventoryRequest++
  window.clearInterval(dayTimer)
})

const days = computed(() => testTrendDays(today.value).slice(-range.value))
const engines = computed(() => simulatedEngineRates(days.value))
const latest = computed(() => days.value.at(-1))
const period = computed(() => `${days.value[0].date} 至 ${latest.value.date}（北京时间）`)
const focusedDate = ref('')
const selected = computed(() => days.value.find(day => day.date === focusedDate.value) || latest.value)
const trendPoints = computed(() => days.value.map((day, index) => ({
  ...day,
  x: 40 + index * 540 / Math.max(1, days.value.length - 1),
  y: 132 - (day.mention_rate - 55) * 4,
})))

const notice = ref('')
const simulationRuns = ref([])
const reports = ref([])
const questions = ref([])
const businesses = ref([])
const units = ref([])
const inventoryState = ref('loading')
const businessFilter = ref('')
const unitFilter = ref('')
const search = ref('')
let inventoryRequest = 0

const unitsInBusiness = computed(() => units.value.filter(unit => !businessFilter.value || unit.business_id === businessFilter.value))
const visibleQuestions = computed(() => questions.value.filter(question => {
  const unit = units.value.find(item => item.id === question.unit_id)
  return (!businessFilter.value || unit?.business_id === businessFilter.value)
    && (!unitFilter.value || question.unit_id === unitFilter.value)
    && question.title.toLowerCase().includes(search.value.trim().toLowerCase())
}))
const unitName = id => units.value.find(unit => unit.id === id)?.name || '未归类'

async function loadQuestionInventory() {
  const tenant = session.tenantId, token = session.token
  if (!isGsnipersGeoTestIdentity(session.user, tenant)) return
  const stamp = ++inventoryRequest
  const current = () => stamp === inventoryRequest && session.tenantId === tenant && session.token === token
    && isGsnipersGeoTestIdentity(session.user, session.tenantId)
  inventoryState.value = 'loading'
  try {
    const [promptList, businessList, unitList] = await Promise.all([
      listGeoPrompts(tenant, {}), listGeoBusinesses(tenant, {status: ''}), listGeoUnits(tenant, {status: ''}),
    ])
    if (!current()) return
    questions.value = promptList.items.map(row => ({
      id: row.id, title: row.question, unit_id: row.unit_id, enabled: row.status === 'active',
    }))
    businesses.value = businessList.items
    units.value = unitList.items
    inventoryState.value = 'ready'
  } catch {
    if (current()) inventoryState.value = 'error'
  }
}

const newQuestion = ref('')
const enginesEnabled = ref(Object.fromEntries(simulatedEngineRates([{mention_rate: 68.7}]).map(engine => [engine.name, true])))
const articles = ref([{id: 1, title: 'AI 自动化获客方案', state: '草稿'}])
const publicationLog = ref([])
const settings = ref({
  projects: 'Gsnipers 测试项目',
  brand: 'Gsnipers',
  knowledge: '用于 GEO 功能验收的模拟项目。',
  structure: '测试站点结构与内容导航',
  placements: '测试媒体与行业指南',
  publishing: '模拟内容分发渠道',
})
const savingSections = ['projects', 'brand', 'knowledge', 'structure', 'placements', 'publishing']
const pct = value => value.toFixed(1) + '%'

function refreshDetection() {
  if (inventoryState.value !== 'ready') {
    notice.value = '请先完成测试提问读取。'
    return
  }
  const questionCount = questions.value.filter(question => question.enabled).length
  const engineCount = Object.values(enginesEnabled.value).filter(Boolean).length
  if (!questionCount || !engineCount) {
    notice.value = '请至少启用一个测试提问和一个模拟引擎。'
    return
  }
  simulationRuns.value.unshift({id: simulationRuns.value.length + 1, date: today.value,
    scope: `${questionCount} 个提问 · ${engineCount} 个引擎`, rate: pct(latest.value.mention_rate)})
  notice.value = '模拟检测已完成，结果已加入本次会话记录。'
}

function addQuestion() {
  const value = newQuestion.value.trim()
  if (!value) return
  const id = Math.max(0, ...questions.value.map(row => row.id)) + 1
  questions.value.push({id, title: value, unit_id: unitFilter.value || null, enabled: true})
  newQuestion.value = ''
}

function generateReport() {
  const id = reports.value.length + 1
  const csv = ['日期,提及率,数据来源', ...days.value.map(day => `${day.date},${pct(day.mention_rate)},模拟数据`)].join('\r\n')
  reports.value.unshift({id, period: period.value, csv})
  notice.value = '模拟报告已生成，可下载 CSV。'
}

function downloadReport(report) {
  const url = URL.createObjectURL(new Blob(['\uFEFF', report.csv], {type: 'text/csv;charset=utf-8'}))
  const link = document.createElement('a')
  link.href = url
  link.download = `Gsnipers-GEO-模拟报告-${report.id}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function addArticle() {
  const id = articles.value.length + 1
  articles.value.unshift({id, title: 'Gsnipers 模拟文章 ' + id, state: '草稿'})
}

function publish(article) {
  article.state = '模拟分发完成'
  publicationLog.value.unshift({id: article.id, title: article.title, date: today.value})
  notice.value = '模拟分发记录已生成。'
}
</script>

<template>
  <section class="simulation">
    <header class="simulation-card simulation-header">
      <div>
        <h1>{{ title }}</h1>
        <p>Gsnipers · 模拟数据 · {{ period }}</p>
      </div>
      <label v-if="['overview', 'visibility', 'report'].includes(section)">
        查询期
        <select v-model.number="range"><option :value="7">近 7 天</option><option :value="14">近 14 天</option><option :value="30">近 30 天</option><option :value="90">近 90 天</option></select>
      </label>
      <button v-if="['visibility', 'questions', 'snapshots'].includes(section) || route.path === '/geo/visibility/snapshots'" @click="refreshDetection">刷新模拟检测</button>
      <button v-if="section === 'report'" @click="generateReport">生成模拟报告</button>
    </header>
    <p v-if="notice" role="status" class="simulation-status">{{ notice }}</p>

    <template v-if="['overview', 'visibility'].includes(section)">
      <div class="simulation-engines">
        <article v-for="engine in engines" :key="engine.name" class="simulation-card">
          <h2>{{ engine.name }}</h2><strong>{{ pct(engine.rate) }}</strong>
        </article>
      </div>
      <article class="simulation-card">
        <h2>每日提及率</h2>
        <p>{{ selected.date }} · {{ pct(selected.mention_rate) }}</p>
        <svg viewBox="0 0 620 156" aria-label="模拟提及率折线图" role="img">
          <path d="M40 32H580 M40 82H580 M40 132H580" fill="none" stroke="#e6e3ee" />
          <polyline :points="trendPoints.map(point => `${point.x},${point.y}`).join(' ')" fill="none" stroke="#773bf0" stroke-width="3"/>
          <circle v-for="point in trendPoints" :key="point.date" :cx="point.x" :cy="point.y"
            :r="point.date === selected.date ? 5 : 3" fill="#773bf0" @pointerenter="focusedDate = point.date">
            <title>{{ point.date }} · {{ pct(point.mention_rate) }}</title>
          </circle>
        </svg>
        <label>查看日期 <select v-model="focusedDate"><option value="">最新日期</option><option v-for="day in days" :key="day.date">{{ day.date }}</option></select></label>
      </article>
      <div v-if="section === 'visibility'" class="simulation-grid">
        <article class="simulation-card"><h2>情感倾向</h2><p>正面 62% · 中性 35% · 负面 3%</p></article>
        <article class="simulation-card"><h2>品牌被提及的方式</h2><p>首选 45% · 备选 31% · 顺带提及 24%</p></article>
        <article class="simulation-card"><h2>AI 回答示例 · 模拟</h2><p>Gsnipers 是本次测试中的示例品牌，用于展示 AI 获客平台在回答中的提及位置。</p></article>
      </div>
      <article v-if="simulationRuns.length" class="simulation-card">
        <h2>模拟检测记录</h2>
        <p v-for="run in simulationRuns" :key="run.id">{{ run.date }} · {{ run.scope }} · {{ run.rate }}</p>
      </article>
    </template>
    <article v-else-if="section === 'report'" class="simulation-card">
      <h2>模拟报告</h2><p v-if="!reports.length">当前查询期尚未生成报告。</p>
      <ul><li v-for="report in reports" :key="report.id">{{ report.period }} <button @click="downloadReport(report)">下载 CSV</button></li></ul>
    </article>
    <article v-else-if="section === 'questions'" class="simulation-card">
      <h2>提问列表</h2>
      <p>沿用现有提问，新增提问和监控状态只在本次模拟会话生效。</p>
      <p v-if="inventoryState === 'loading'" role="status">正在读取提问…</p>
      <p v-else-if="inventoryState === 'error'" role="alert">提问读取失败。<button @click="loadQuestionInventory">重试</button></p>
      <template v-else>
        <div class="simulation-filters">
          <label>业务 <select v-model="businessFilter" @change="unitFilter = ''"><option value="">全部业务</option><option v-for="business in businesses" :key="business.id" :value="business.id">{{ business.name }}</option></select></label>
          <label>关键词 <select v-model="unitFilter"><option value="">全部关键词</option><option v-for="unit in unitsInBusiness" :key="unit.id" :value="unit.id">{{ unit.name }}</option></select></label>
          <label>搜索提问 <input v-model="search" type="search"></label>
        </div>
        <form @submit.prevent="addQuestion"><label>提问 <input v-model="newQuestion" required maxlength="150"></label> <button>新增测试提问</button></form>
        <p v-if="!visibleQuestions.length">当前筛选下暂无提问。</p>
        <table v-else class="simulation-questions">
          <thead><tr><th scope="col">提问</th><th scope="col">关键词</th><th scope="col">模拟监控</th></tr></thead>
          <tbody><tr v-for="question in visibleQuestions" :key="question.id">
            <td>{{ question.title }}</td><td>{{ unitName(question.unit_id) }}</td>
            <td><label><input v-model="question.enabled" type="checkbox" :aria-label="question.title + '的模拟监控状态'"> {{ question.enabled ? '监控中' : '已暂停' }}</label></td>
          </tr></tbody>
        </table>
      </template>
      <p v-for="run in simulationRuns" :key="run.id">模拟检测 · {{ run.date }} · {{ run.scope }} · {{ run.rate }}</p>
    </article>
    <article v-else-if="section === 'competitors'" class="simulation-card">
      <h2>模拟品牌对比</h2><p>Gsnipers {{ pct(latest.mention_rate) }} · 测试品牌 A 42.0% · 测试品牌 B 28.0%</p>
    </article>
    <article v-else-if="section === 'citations'" class="simulation-card">
      <h2>模拟信源</h2><ul><li>产品说明 · example.com/geo/product</li><li>行业指南 · example.org/geo/guide</li></ul>
    </article>
    <article v-else-if="section === 'tasks'" class="simulation-card">
      <h2>模拟文章</h2><button @click="addArticle">生成模拟文章</button>
      <ul><li v-for="article in articles" :key="article.id">{{ article.title }} · {{ article.state }} <button :disabled="article.state !== '草稿'" @click="publish(article)">模拟分发</button></li></ul>
    </article>
    <article v-else-if="section === 'external-publications'" class="simulation-card">
      <h2>模拟分发记录</h2><p v-if="!publicationLog.length">本次会话暂无模拟分发。</p>
      <ul><li v-for="entry in publicationLog" :key="entry.id">{{ entry.date }} · {{ entry.title }}</li></ul>
    </article>
    <article v-else-if="section === 'models'" class="simulation-card">
      <h2>模拟引擎设置</h2>
      <ul><li v-for="engine in engines" :key="engine.name"><label><input v-model="enginesEnabled[engine.name]" type="checkbox"> {{ engine.name }}</label></li></ul>
    </article>
    <article v-else-if="savingSections.includes(section)" class="simulation-card">
      <form @submit.prevent="notice = '模拟设置已保存到本次会话。'">
        <label>{{ title }} <input v-model.trim="settings[section]" required maxlength="150"></label>
        <button>保存模拟设置</button>
      </form>
    </article>
    <article v-else class="simulation-card"><p>本测试场景暂无此页面的记录。</p></article>
  </section>
</template>

<style scoped>
.simulation { display: grid; gap: 16px; color: #22263b; }
.simulation-card { min-width: 0; padding: 20px; background: white; border: 1px solid #e7e3ef; border-radius: 12px; }
.simulation-header { display: flex; flex-wrap: wrap; align-items: center; gap: 14px; }
.simulation-header > div { flex: 1 1 250px; }
h1 { margin: 0; font-size: 24px; }
h2 { margin: 0 0 8px; font-size: 16px; }
p { margin: 6px 0; }
.simulation-engines, .simulation-grid { display: grid; gap: 14px; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); }
.simulation-engines strong { font-size: 28px; color: #34236a; }
.simulation-status { padding: 8px 14px; color: #5325ab; }
svg { display: block; width: 100%; height: 190px; }
button, select, input { padding: 6px 10px; border: 1px solid #ded8ea; border-radius: 6px; }
button { cursor: pointer; background: #f3ecff; color: #48218c; }
button:disabled { opacity: .5; cursor: default; }
form, li { margin: 8px 0; }
.simulation-filters { display: flex; flex-wrap: wrap; gap: 10px; margin: 12px 0; }
.simulation-questions { width: 100%; border-collapse: collapse; }
.simulation-questions th, .simulation-questions td { padding: 8px; text-align: left; border-bottom: 1px solid #e7e3ef; }
</style>
