<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export-csv" type="button" @click="exportRows">
          导出CSV清单
        </button>
        <button class="btn" data-testid="export-json" type="button" @click="exportJSON">
          导出JSON
        </button>
        <button class="btn" data-testid="batch-confirm" type="button" @click="batchConfirmAll" :disabled="batchPending === 0">
          批量确认({{ batchPending }})
        </button>
        <button class="btn ghost" data-testid="batch-rollback" type="button" @click="batchRollbackAll" :disabled="confirmedCount === 0">
          批量撤回({{ confirmedCount }})
        </button>
      </div>
    </header>

    <TagRegistrationPanel
      v-if="isTagModule"
      :sessions="tagSessions"
      :confirmed-count="confirmedCount"
      :loading="tagResumeLoading"
      :confirming-id="tagCardConfirmingId"
      @continue-latest="continueLatestDraft"
      @resume="resumeTagSession"
      @confirm="confirmTagSessionCard"
      @discard="discardTagSessionCard"
    />

    <details class="cross-module-panel" v-if="crossModuleData.length">
      <summary>跨模块关联数据</summary>
      <ul class="cross-list">
        <li v-for="item in crossModuleData" :key="item.label">
          <strong>{{ item.label }}</strong>：{{ item.value }}
        </li>
      </ul>
    </details>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in meta.actions"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据，可先登记{{ meta.entity }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal" @click.self="closeCreate">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>

        <div v-if="isTagModule" class="tag-path-bar" data-testid="tag-path-bar">
          <span v-if="tagLoadingPath" class="loading-indicator" data-testid="tag-path-loading">
            正在加载原录入路径…
          </span>
          <span v-else-if="tagActiveSessionId" data-testid="tag-path-restored">
            已载入原录入路径{{ tagRestoredAt ? `（保存于 ${tagRestoredAt}）` : '' }}，切到其他页面也不会丢失
          </span>
          <span v-else data-testid="tag-path-new">填写内容会自动保留为未完登记，可随时点「继续登记」回来</span>
        </div>

        <ul v-if="isTagModule && tagFormErrors.length" class="tag-form-errors" data-testid="tag-form-errors">
          <li v-for="message in tagFormErrors" :key="message">{{ message }}</li>
        </ul>

        <div
          v-if="isTagModule && tagConflictReceipt && !tagConflictReceipt.accepted"
          class="tag-modal-conflict"
          data-testid="tag-modal-conflict"
        >
          <strong>原提交确认被退回 · 未取得办理资格</strong>
          <p class="tag-modal-reason" data-testid="tag-modal-reason">{{ tagConflictReceipt.reason }}</p>
          <p class="tag-modal-commits">
            原提交 A：<code class="mono" data-testid="tag-modal-original-commit">{{ tagConflictReceipt.originalCommitDisplay }}</code>
            ／ 新提交 B：<code class="mono" data-testid="tag-modal-current-commit">{{ tagConflictReceipt.currentCommitDisplay ?? '—' }}</code>
          </p>
          <p class="tag-modal-hint">请按退回原因核对后点「重新确认」；已有 B 结果不会被旧表单覆盖。</p>
        </div>

        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input
            v-model="createValues[field]"
            :data-testid="`create-${field}`"
            :required="meta.fields.slice(0, 3).includes(field)"
            :disabled="isTagModule && tagLoadingPath"
          />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="closeCreate">取消</button>
          <button
            v-if="isTagModule"
            class="btn"
            data-testid="tag-save-draft"
            type="button"
            :disabled="tagLoadingPath || tagConfirming"
            @click="saveTagDraftNow"
          >
            保存草稿
          </button>
          <button
            class="btn primary"
            data-testid="submit-create"
            type="submit"
            :disabled="creating || tagConfirming || (isTagModule && tagLoadingPath)"
          >
            {{ submitButtonLabel }}
          </button>
        </div>
      </form>
    </div>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="tagNotice" class="tag-notice" data-testid="tag-notice">{{ tagNotice }}</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'

import {
  createEntry,
  downloadEntries,
  downloadAllJSON,
  listEntries,
  moduleMeta,
  runAction as applyAction,
  batchConfirm,
  batchRollback,
} from '@/api/local-service'
import {
  confirmTagRegistration,
  discardTagSession,
  recoverPendingTagConfirmations,
  saveTagDraftValues,
} from '@/api/tag-registration'
import { listRows, storageKey } from '@/data/local-store'
import { TAG_SESSION_STORAGE_KEY, type TagConfirmReceipt, type TagRegistrationSession } from '@/domain/tag-registration'
import TagRegistrationPanel from './tag/TagRegistrationPanel.vue'
import type { EntryRow } from '@/data/types'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const isTagModule = computed(() => meta.key === 'tag')
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})

// ===== 构建标签：未完登记路径 / 继续登记 / 冲突核对 =====
const tagSessions = ref<TagRegistrationSession[]>([])
const tagResumeLoading = ref(false)
const tagLoadingPath = ref(false)
const tagConfirming = ref(false)
const tagCardConfirmingId = ref<string | null>(null)
const tagActiveSessionId = ref<string | null>(null)
const tagRestoredAt = ref('')
const tagFormErrors = ref<string[]>([])
const tagConflictReceipt = ref<TagConfirmReceipt | null>(null)
const tagNotice = ref('')

const submitButtonLabel = computed(() => {
  if (creating.value || tagConfirming.value) return '提交中…'
  if (!isTagModule.value) return '确认登记'
  return tagConflictReceipt.value && !tagConflictReceipt.value.accepted ? '重新确认' : '确认标签登记'
})

function blankFormValues(): Record<string, string> {
  return Object.fromEntries(meta.fields.map((field) => [field, '']))
}

function refreshTagSessions() {
  tagSessions.value = recoverPendingTagConfirmations()
}

// 表单每次变更都同步落盘：值班人录入到一半直接切走也不会丢路径。
watch(
  createValues,
  () => {
    if (!isTagModule.value || !showCreate.value || tagLoadingPath.value) return
    const hasContent = meta.fields.some((field) => String(createValues.value[field] ?? '').trim() !== '')
    if (!hasContent) return
    const { session } = saveTagDraftValues(tagActiveSessionId.value, createValues.value)
    tagActiveSessionId.value = session.id
    tagSessions.value = recoverPendingTagConfirmations()
  },
  { flush: 'sync', deep: true },
)
const stats = computed(() => [
  { label: meta.metrics[0], value: total.value },
  { label: meta.metrics[1], value: rows.value.filter((row) => row.status === meta.statuses[1]).length },
  {
    label: meta.metrics[2],
    value: rows.value.filter((row) => row.status === (meta.statuses.includes('已确认') ? '已确认' : meta.statuses[meta.statuses.length - 1])).length,
  },
])
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)
const confirmedCount = computed(() => rows.value.filter(r => r.status === '已确认').length)
const batchPending = computed(() => rows.value.filter(r => r.status === '待确认').length)

// 跨模块关联数据展示
const crossModuleData = computed(() => {
  const items: { label: string; value: string }[] = []
  try {
    if (meta.key === 'dep') {
      const vulnRows = listRows('vuln')
      const relatedCount = rows.value.filter(r => vulnRows.some(v => String(v['受影响包'] ?? '') === String(r['包名'] ?? ''))).length
      items.push({ label: '关联漏洞包数', value: String(relatedCount) })
      items.push({ label: '漏洞记录总数', value: String(vulnRows.length) })
    }
    if (meta.key === 'vuln') {
      const depRows = listRows('dep')
      items.push({ label: '依赖清单数', value: String(depRows.length) })
    }
    if (meta.key === 'artifact') {
      const signRows = listRows('sign')
      const relatedSigns = rows.value.filter(r => signRows.some(s => String(s['签名对象'] ?? '') === String(r['产物路径'] ?? ''))).length
      items.push({ label: '关联签名验证数', value: String(relatedSigns) })
    }
    if (meta.key === 'sign') {
      const artifactRows = listRows('artifact')
      items.push({ label: '构建产物数', value: String(artifactRows.length) })
    }
    if (meta.key === 'config') {
      const envRows = listRows('env_var')
      items.push({ label: '环境变量数', value: String(envRows.length) })
    }
    if (meta.key === 'license') {
      const depRows = listRows('dep')
      items.push({ label: '依赖清单数', value: String(depRows.length) })
    }
    if (meta.key === 'monitor') {
      const alertCount = rows.value.filter(r => (Number(r['当前值']) || 0) > (Number(r['阈值']) || Infinity)).length
      items.push({ label: '告警项数', value: String(alertCount) })
    }
  } catch { /* ignore */ }
  return items
})

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function exportJSON() {
  errorMessage.value = ''
  try { downloadAllJSON() } catch (error) { errorMessage.value = error instanceof Error ? error.message : 'JSON导出失败' }
}

async function batchConfirmAll() {
  errorMessage.value = ''
  try {
    const result = batchConfirm(meta.key)
    errorMessage.value = result.errors.length ? `批量确认：成功${result.processed}条，失败${result.failed}条` : `批量确认完成：处理${result.processed}条`
    await reload()
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '批量确认失败' }
}

async function batchRollbackAll() {
  errorMessage.value = ''
  try {
    const result = batchRollback(meta.key)
    errorMessage.value = result.errors.length ? `批量撤回：成功${result.processed}条，失败${result.failed}条` : `批量撤回完成：处理${result.processed}条`
    await reload()
  } catch (error) { errorMessage.value = error instanceof Error ? error.message : '批量撤回失败' }
}

function openCreate() {
  createValues.value = blankFormValues()
  errorMessage.value = ''
  tagNotice.value = ''
  tagFormErrors.value = []
  tagConflictReceipt.value = null
  tagRestoredAt.value = ''
  tagActiveSessionId.value = null
  tagLoadingPath.value = false
  showCreate.value = true
}

function closeCreate() {
  showCreate.value = false
  tagLoadingPath.value = false
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 继续登记入口：异步加载最近一条未完成路径；没有草稿时直接开新表单。 */
async function continueLatestDraft() {
  if (tagResumeLoading.value) return
  tagResumeLoading.value = true
  errorMessage.value = ''
  try {
    await wait(420) // 呈现「登记入口仍在加载」的原路径加载过程
    const sessions = recoverPendingTagConfirmations()
    tagSessions.value = sessions
    const target = [...sessions]
      .filter((session) => session.status !== 'accepted' || session.lastReceipt?.accepted === false)
      .sort((a, b) => b.updatedAt - a.updatedAt)[0] ?? [...sessions].sort((a, b) => b.updatedAt - a.updatedAt)[0]
    if (target) {
      await resumeTagSession(target)
    } else {
      openCreate()
    }
  } finally {
    tagResumeLoading.value = false
  }
}

/** 从草稿箱 / 回执卡片加载一条原录入路径到登记弹窗。 */
async function resumeTagSession(session: TagRegistrationSession) {
  tagFormErrors.value = []
  errorMessage.value = ''
  tagNotice.value = ''
  tagConflictReceipt.value = session.lastReceipt && !session.lastReceipt.accepted ? session.lastReceipt : null
  tagActiveSessionId.value = session.id
  tagRestoredAt.value = session.savedText
  tagLoadingPath.value = true
  showCreate.value = true
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, String(session.values[field] ?? '')]))
  await wait(380)
  tagLoadingPath.value = false
}

/** 弹窗里的「保存草稿」：立即落盘当前路径，不做确认核对。 */
function saveTagDraftNow() {
  const { session, sessions } = saveTagDraftValues(tagActiveSessionId.value, createValues.value)
  tagActiveSessionId.value = session.id
  tagSessions.value = sessions
  tagRestoredAt.value = session.savedText
  tagNotice.value = '草稿已保留，可随时通过「继续登记」加载原录入路径'
}

async function submitCreate() {
  if (isTagModule.value) {
    await submitTagConfirmation()
    return
  }
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

async function submitTagConfirmation() {
  tagConfirming.value = true
  errorMessage.value = ''
  tagFormErrors.value = []
  tagNotice.value = ''
  try {
    const result = await confirmTagRegistration({
      sessionId: tagActiveSessionId.value,
      values: createValues.value,
    })
    tagSessions.value = result.sessions
    await reload()
    if (!result.ok && result.outcome === 'invalid') {
      tagFormErrors.value = result.errors ?? [result.message]
      errorMessage.value = result.message
      return
    }
    if (result.outcome === 'conflicted' && result.receipt) {
      // 冲突：保留弹窗与旧表单，展示针对原提交的退回原因，等待重新确认。
      tagConflictReceipt.value = result.receipt
      tagFormErrors.value = []
      return
    }
    // 已受理 / 幂等：关闭弹窗，回执卡片展示指向的提交与生效时刻。
    tagConflictReceipt.value = null
    tagNotice.value = result.message
    showCreate.value = false
    await nextTick()
    document.querySelector('[data-testid="tag-receipt-panel"]')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '标签确认失败'
  } finally {
    tagConfirming.value = false
  }
}

/** 草稿卡片上的直接「确认」：使用该草稿已保存的内容走同一套核对。 */
async function confirmTagSessionCard(session: TagRegistrationSession) {
  tagCardConfirmingId.value = session.id
  errorMessage.value = ''
  tagNotice.value = ''
  try {
    const result = await confirmTagRegistration({ sessionId: session.id, values: session.values })
    tagSessions.value = result.sessions
    await reload()
    if (result.outcome === 'conflicted') {
      tagNotice.value = '核对发现同名标签冲突，已保留草稿并给出退回原因'
    } else if (result.ok) {
      tagNotice.value = result.message
    }
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '标签确认失败'
  } finally {
    tagCardConfirmingId.value = null
  }
}

function discardTagSessionCard(session: TagRegistrationSession) {
  tagSessions.value = discardTagSession(session.id)
  if (tagActiveSessionId.value === session.id) closeCreate()
  tagNotice.value = '已放弃该条未完登记草稿'
}

// 另一个标签页 / 另一次操作写入台账或会话时，本页及时刷新核对视图。
function handleExternalStorage(event: StorageEvent) {
  if (event.key === TAG_SESSION_STORAGE_KEY || event.key === storageKey()) {
    refreshTagSessions()
    void reload()
  }
}

function handleVisibilityRefresh() {
  if (document.visibilityState === 'visible') {
    refreshTagSessions()
    void reload()
  }
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action)
    if (!result.ok) throw new Error(result.message)
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(() => {
  void reload()
  if (isTagModule.value) {
    refreshTagSessions()
    window.addEventListener('storage', handleExternalStorage)
    document.addEventListener('visibilitychange', handleVisibilityRefresh)
  }
})

onUnmounted(() => {
  window.removeEventListener('storage', handleExternalStorage)
  document.removeEventListener('visibilitychange', handleVisibilityRefresh)
})
</script>

<style scoped>
.tag-path-bar {
  margin: 4px 0 12px;
  padding: 8px 12px;
  border-radius: 8px;
  background: #eef4ec;
  border: 1px solid #cddcc8;
  color: #344e40;
  font-size: 12px;
  line-height: 1.6;
}
.tag-form-errors {
  margin: 0 0 12px;
  padding: 10px 12px 10px 28px;
  border-radius: 8px;
  background: #fdeceb;
  border: 1px solid #f3c2bd;
  color: #9b1c12;
  font-size: 12px;
  line-height: 1.7;
}
.tag-modal-conflict {
  margin: 0 0 14px;
  padding: 12px 14px;
  border-radius: 10px;
  background: #fff7f6;
  border: 1px solid #f0bdb6;
  color: #7a1710;
  font-size: 13px;
  line-height: 1.7;
}
.tag-modal-conflict > strong {
  display: block;
  margin-bottom: 6px;
  color: #9b1c12;
}
.tag-modal-reason {
  margin: 0 0 8px;
}
.tag-modal-commits {
  margin: 0 0 6px;
  font-size: 12px;
  word-break: break-all;
}
.tag-modal-commits code {
  background: #fbe3e0;
  border: 1px solid #f0bdb6;
  border-radius: 5px;
  padding: 1px 6px;
}
.tag-modal-hint {
  margin: 0;
  font-size: 12px;
  color: #9b1c12;
}
.tag-notice {
  color: #166534;
  font-size: 12px;
}
</style>
