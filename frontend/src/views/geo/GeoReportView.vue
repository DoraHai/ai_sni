<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import GeoWorkbenchPage from '../../components/GeoWorkbenchPage.vue'
import { useGeoTenant } from '../../composables/useGeoTenant'
import { fetchGeoProjects } from '../../api/geoProjects'
import {
  listGeoBusinesses, previewGeoPublicationLinks, confirmGeoPublicationLinks,
  fetchGeoMentionTrends, fetchGeoUrlCitations, fetchGeoReportTemplate,
  saveGeoReportTemplate, downloadGeoReport,
} from '../../api/geoContent'
import { reportParams, rateLabel, SOURCE_LABELS, safeFilename } from '../../utils/geoReport'
import { shanghaiDate } from '../../utils/geoDate'

import { session } from '../../store/session'
import { isGsnipersGeoTestIdentity } from '../../utils/geoDemoIdentity'
const { tenantId } = useGeoTenant()
const testing = computed(() => isGsnipersGeoTestIdentity(session.user, tenantId.value))
const today = shanghaiDate()
const period = ref([`${today.slice(0, 7)}-01`, today])
const projectId = ref('')
const businessId = ref('')
const projects = ref([])
const businesses = ref([])
const granularity = ref('day')
const source = ref(testing.value ? 'simulated' : 'real')
const trends = ref([])
const citations = ref([])
const sections = ref([])
const busy = ref(false)
const error = ref('')
const importOpen = ref(false)
const file = ref(null)
const pasted = ref('')
const preview = ref([])
const importBusy = ref(false)
const params = computed(() => reportParams({ from: period.value?.[0], to: period.value?.[1], projectId: projectId.value, businessId: businessId.value, granularity: granularity.value, provenance: source.value }))
const validCount = computed(() => preview.value.filter(row => row.status === '有效').length)
const scopedBusinesses = computed(() => {
  if (!projectId.value) return businesses.value
  const ids = projects.value.find(p => p.id === projectId.value)?.business_scope?.business_ids || []
  return businesses.value.filter(b => ids.includes(b.id))
})
let revision = 0
let templateRevision = 0

async function loadChoices() {
  if (!tenantId.value) return
  try {
    const [p, b] = await Promise.all([fetchGeoProjects(tenantId.value), listGeoBusinesses(tenantId.value)])
    projects.value = p.projects || []
    businesses.value = b.items || b.businesses || []
  } catch (e) { error.value = e.message || '无法加载项目' }
}
async function loadData() {
  if (!tenantId.value || !period.value?.[0] || !period.value?.[1]) return
  const current = ++revision
  busy.value = true
  error.value = ''
  try {
    const [t, c] = await Promise.all([
      fetchGeoMentionTrends(tenantId.value, params.value),
      fetchGeoUrlCitations(tenantId.value, params.value),
    ])
    if (current !== revision) return
    trends.value = t.items || []
    citations.value = c.items || []
  } catch (e) { if (current === revision) error.value = e.message || '报告数据加载失败' }
  finally { if (current === revision) busy.value = false }
}
async function loadTemplate() {
  const current = ++templateRevision
  sections.value = []
  if (!tenantId.value || !projectId.value) return
  try {
    const result = await fetchGeoReportTemplate(tenantId.value, projectId.value)
    if (current === templateRevision) sections.value = result.sections || []
  } catch (e) { if (current === templateRevision) error.value = e.message || '模板加载失败' }
}
async function saveTemplate(reset = false) {
  if (!projectId.value) return
  try {
    sections.value = (await saveGeoReportTemplate(tenantId.value, projectId.value, reset ? null : sections.value)).sections
    ElMessage.success(reset ? '已恢复默认模板' : '模板已保存')
  } catch (e) { ElMessage.error(e.message || '保存失败') }
}
function move(index, delta) {
  const next = index + delta
  if (next < 0 || next >= sections.value.length) return
  const copy = [...sections.value]
  ;[copy[index], copy[next]] = [copy[next], copy[index]]
  sections.value = copy
}
async function download(format) {
  if (!period.value?.[0] || !period.value?.[1]) return
  busy.value = true
  try {
    const targetTenant = tenantId.value
    const targetParams = { ...params.value }
    if (testing.value && format === 'pdf') return window.print()
    const blob = testing.value ? new Blob(['\ufeff引擎,周期,提及数,样本数,提及率\n' +
      trends.value.map(r => [r.engine,r.bucket,r.mentions,r.samples,rateLabel(r)].join(',')).join('\n')],
      {type:'text/csv;charset=utf-8'}) : await downloadGeoReport(targetTenant, format, targetParams)
    if (targetTenant !== tenantId.value || targetParams.project_id !== params.value.project_id || targetParams.business_id !== params.value.business_id) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = testing.value ? "GEO-模拟明细.csv" : safeFilename(period.value[0], period.value[1], format === 'pdf' ? '报告' : '明细')
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (e) { ElMessage.error(e.message || '下载失败') }
  finally { busy.value = false }
}
async function previewImport() {
  importBusy.value = true
  try {
    preview.value = (await previewGeoPublicationLinks(tenantId.value, businessId.value, file.value, pasted.value, projectId.value)).items || []
  } catch (e) { ElMessage.error(e.message || '预检失败') }
  finally { importBusy.value = false }
}
async function confirmImport() {
  importBusy.value = true
  try {
    const result = await confirmGeoPublicationLinks(tenantId.value, businessId.value, preview.value, projectId.value)
    preview.value = result.items || []
    ElMessage.success(`成功导入 ${result.applied_count} 条`)
    await loadData()
  } catch (e) { ElMessage.error(e.message || '导入失败') }
  finally { importBusy.value = false }
}
watch(tenantId, async () => { ++revision; ++templateRevision; trends.value = []; citations.value = []; sections.value = []; preview.value = []; projectId.value = ''; businessId.value = ''; await loadChoices(); await loadData() })
watch([period, businessId, granularity, source], loadData, { deep: true })
watch(projectId, () => { businessId.value = ''; preview.value = []; trends.value = []; citations.value = []; loadTemplate(); loadData() })
onMounted(async () => { await loadChoices(); await loadData() })
</script>

<template>
  <GeoWorkbenchPage title="GEO 报告" sub="已存回答样本与发布链接；无样本显示无数据；报告查询期以本页日期范围为准（北京时间）" :loading="busy" :show-period="false">
    <div class="geo-report">
      <el-alert v-if="error" type="error" :title="error" :closable="false" />
      <div class="report-controls">
        <el-select v-model="projectId" placeholder="全部项目" clearable style="width:180px"><el-option v-for="p in projects" :key="p.id" :label="p.name" :value="p.id" /></el-select>
        <el-select v-model="businessId" placeholder="全部业务" clearable style="width:180px"><el-option v-for="b in scopedBusinesses" :key="b.id" :label="b.name" :value="b.id" /></el-select>
        <el-date-picker v-model="period" class="report-period" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期（北京）" end-placeholder="结束日期（北京）" />
        <el-button @click="download('xlsx')">{{ testing ? '导出 CSV' : '导出 Excel' }}</el-button>
        <el-button type="primary" @click="download('pdf')">生成 GEO 报告 (PDF)</el-button>
        <el-button @click="importOpen = true">批量上传发布链接</el-button>
      </div>
      <el-alert type="info" :closable="false" title="选择项目后，仅统计明确绑定到该项目的业务、问题和发布记录。未绑定业务的项目显示无数据。真实、人工、模拟与未知样本分别查看。" />
      <section class="report-card"><h2>各 AI 引擎提及率</h2>
        <div class="report-controls"><el-radio-group v-model="granularity"><el-radio-button value="day">按天</el-radio-button><el-radio-button value="week">按周</el-radio-button><el-radio-button value="month">按月</el-radio-button></el-radio-group>
          <el-select v-model="source" style="width:160px"><el-option v-for="(label, key) in SOURCE_LABELS" :key="key" :label="label" :value="key" /></el-select></div>
        <el-table :data="trends" border max-height="420" empty-text="无数据"><el-table-column prop="engine" label="AI 引擎" /><el-table-column prop="bucket" label="周期" /><el-table-column prop="mentions" label="提及数" /><el-table-column prop="samples" label="样本数" /><el-table-column label="提及率"><template #default="{ row }">{{ rateLabel(row) }}</template></el-table-column></el-table>
      </section>
      <section class="report-card"><h2>已发布 URL 引用追踪</h2><p>精准匹配为规范化 URL 一致；宽松匹配需人工核对。同域名不会计为精准引用。</p>
        <p>引用次数按回答中的URL匹配计数。来源页正文核验保留实际检查时间，不表示AI引用内容已审核准确。</p><el-table :data="citations" border empty-text="无发布链接"><el-table-column type="expand"><template #default="{ row }"><el-table :data="row.matches" size="small" empty-text="无数据"><el-table-column prop="sample_id" label="样本 ID" /><el-table-column prop="engine" label="引擎" /><el-table-column prop="date" label="日期" /><el-table-column prop="matched_url" label="命中来源 URL" /><el-table-column label="匹配"><template #default="{ row: m }">{{ m.kind === 'exact' ? '精准' : '宽松' }}</template></el-table-column></el-table></template></el-table-column>
          <el-table-column prop="published_url" label="发布 URL" min-width="300" show-overflow-tooltip /><el-table-column prop="channel" label="渠道" /><el-table-column prop="exact_count" label="精准" /><el-table-column prop="loose_count" label="宽松" /><el-table-column label="来源页正文核验" min-width="180"><template #default="{ row }">{{ row.source_verification?.verified ? '已核验登记正文' : '待核验或有异常' }}<small v-if="row.source_verification?.checked_at"> · {{ row.source_verification.checked_at }}</small></template></el-table-column></el-table>
      </section>
      <section class="report-card"><h2>报告模板</h2><p v-if="!projectId">选择项目后可调整章节。</p><template v-else><div v-for="(item, index) in sections" :key="item.key" class="section-row"><el-checkbox v-model="item.visible">显示</el-checkbox><el-input v-model="item.title" maxlength="60" /><el-button size="small" :disabled="index === 0" @click="move(index, -1)">上移</el-button><el-button size="small" :disabled="index === sections.length - 1" @click="move(index, 1)">下移</el-button></div><el-button type="primary" @click="saveTemplate()">保存模板</el-button><el-button @click="saveTemplate(true)">恢复默认</el-button></template></section>
    </div>
    <el-dialog v-model="importOpen" title="批量上传发布链接" width="80%"><p>支持 UTF-8 CSV、XLSX 或粘贴表格。列：task_id 或 task_title、channel、url、published_at（可选）。最多 500 行、2 MB。</p>
      <input type="file" accept=".csv,.xlsx,.tsv" @change="file = $event.target.files?.[0] || null; preview = []" />
      <el-input v-model="pasted" type="textarea" :rows="5" placeholder="task_id,channel,url,published_at" @input="preview = []" />
      <el-button :loading="importBusy" @click="previewImport">预检</el-button>
      <el-table :data="preview" border max-height="320"><el-table-column prop="row_number" label="行" width="60" /><el-table-column prop="task_id" label="任务 ID" /><el-table-column prop="channel" label="渠道" /><el-table-column prop="url" label="URL" min-width="240" /><el-table-column prop="status" label="状态" /><el-table-column label="错误"><template #default="{ row }">{{ row.errors?.join('；') || '—' }}</template></el-table-column></el-table>
      <template #footer><el-button @click="importOpen = false">关闭</el-button><el-button type="primary" :disabled="!validCount" :loading="importBusy" @click="confirmImport">确认导入有效行 ({{ validCount }})</el-button></template>
    </el-dialog>
  </GeoWorkbenchPage>
</template>

<style scoped>
.geo-report { display:grid; gap:20px; }.report-controls { display:flex; flex-wrap:wrap; align-items:center; gap:10px; margin-bottom:14px; }.report-card { padding:20px; background:#fff; border:1px solid #dce6eb; border-radius:12px; }.report-card h2 { margin:0 0 12px; font-size:18px; }.section-row { display:flex; align-items:center; gap:8px; margin:8px 0; }.section-row .el-input { max-width:350px; }
.geo-report, .geo-report > *, .report-card { min-width:0; }
.report-controls > * { max-width:100%; box-sizing:border-box; }
.report-controls :deep(.el-button) { margin-left:0; }
.report-card :deep(.el-table) { width:100%; }
@media(max-width:640px) {
  .report-card { padding:12px; }
  .report-controls :deep(.report-period) { flex:0 0 100%; width:100%; min-width:0; }
  .section-row { flex-wrap:wrap; }
}
</style>
