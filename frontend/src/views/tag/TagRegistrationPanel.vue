<template>
  <aside class="tag-resume-panel" data-testid="tag-resume-panel" aria-label="构建标签继续登记">
    <div class="tag-resume-head">
      <div class="tag-resume-intro">
        <h3>继续登记 · 未完登记路径</h3>
        <p>
          录入标签名称、绑定提交、创建时刻后内容会自动留存；切去「构建产物」列表核对再返回，
          可从这里加载原录入路径。<strong>已确认的标签</strong>在下方台账表中，
          <strong>还在填写中的草稿</strong>在草稿箱分别列出。
        </p>
      </div>
      <div class="tag-resume-entry">
        <button
          class="btn primary tag-continue-btn"
          data-testid="tag-continue-entry"
          type="button"
          :disabled="loading"
          @click="emit('continue-latest')"
        >
          <span v-if="loading" class="loading-indicator">正在加载原录入路径…</span>
          <template v-else>继续登记</template>
        </button>
        <small class="tag-entry-hint" data-testid="tag-entry-hint">浏览器返回构建标签时按需要加载原录入路径</small>
      </div>
    </div>

    <div class="tag-count-row">
      <span class="badge badge-green" data-testid="tag-confirmed-count">已确认标签 {{ confirmedCount }}</span>
      <span class="badge badge-yellow" data-testid="tag-draft-count">填写中草稿 {{ draftSessions.length }}</span>
      <span v-if="conflictedCount" class="badge badge-red" data-testid="tag-conflicted-count">
        冲突待重新确认 {{ conflictedCount }}
      </span>
    </div>

    <p v-if="latestResolution" class="tag-latest-resolution" :class="latestResolution.accepted ? 'is-ok' : 'is-bad'" data-testid="tag-latest-resolution">
      {{ latestResolution.text }}
    </p>

    <section class="tag-draft-box" data-testid="tag-draft-panel">
      <h4>还在填写中的草稿</h4>
      <p v-if="!draftSessions.length" class="tag-empty" data-testid="tag-draft-empty">
        暂无未完成草稿。点击页面上方「登记构建标签」录入，填写内容会自动保存在这里。
      </p>
      <ul v-else class="tag-session-list" data-testid="tag-draft-list">
        <li
          v-for="session in draftSessions"
          :key="session.id"
          class="tag-session-card"
          :data-testid="`tag-draft-${session.id}`"
          :data-status="session.status"
        >
          <div class="tag-session-main">
            <div class="tag-session-title">
              <strong data-testid="`tag-draft-name-${session.id}`">{{ session.tagName || '未命名标签' }}</strong>
              <span class="badge" :class="session.status === 'conflicted' ? 'badge-red' : 'badge-yellow'">
                {{ session.status === 'conflicted' ? '冲突 · 待重新确认' : session.status === 'confirming' ? '确认加载中' : '填写中' }}
              </span>
            </div>
            <dl class="tag-session-fields">
              <div>
                <dt>绑定提交</dt>
                <dd class="mono" :data-testid="`tag-draft-commit-${session.id}`">{{ session.commitDisplay || session.commit || '—' }}</dd>
              </div>
              <div>
                <dt>创建时刻</dt>
                <dd>{{ session.createdAtLabel || '—' }}</dd>
              </div>
              <div>
                <dt>最近保存</dt>
                <dd>{{ session.savedText }}</dd>
              </div>
            </dl>
            <p
              v-if="session.lastReceipt && !session.lastReceipt.accepted"
              class="tag-card-reason"
              :data-testid="`tag-card-reason-${session.id}`"
            >
              <span class="tag-reason-label">退回原因：</span>{{ session.lastReceipt.reason }}
            </p>
          </div>
          <div class="tag-session-actions">
            <button
              class="btn"
              type="button"
              :data-testid="`tag-resume-${session.id}`"
              @click="emit('resume', session)"
            >
              继续填写
            </button>
            <button
              class="btn primary"
              type="button"
              :data-testid="`tag-confirm-${session.id}`"
              :disabled="confirmingId === session.id"
              @click="emit('confirm', session)"
            >
              {{ confirmingId === session.id ? '确认中…' : '确认' }}
            </button>
            <button
              class="btn ghost"
              type="button"
              :data-testid="`tag-discard-${session.id}`"
              @click="emit('discard', session)"
            >
              放弃草稿
            </button>
          </div>
        </li>
      </ul>
    </section>

    <section class="tag-receipt-box" data-testid="tag-receipt-panel">
      <h4>确认结果与生效复核</h4>
      <p v-if="!receipts.length" class="tag-empty" data-testid="tag-receipt-empty">
        暂无确认回执。确认后这里会显示：已受理时结果指向的提交与生效时刻；冲突退回时针对原提交的退回原因。
      </p>
      <ul v-else class="tag-receipt-list">
        <li
          v-for="receipt in receipts"
          :key="receipt.receiptId"
          class="tag-receipt-card"
          :class="receipt.accepted ? 'is-accepted' : 'is-conflict'"
          :data-testid="`tag-receipt-${receipt.receiptId}`"
        >
          <template v-if="receipt.accepted">
            <div class="tag-receipt-head">
              <span class="badge badge-green" :data-testid="`tag-receipt-status-${receipt.receiptId}`">已受理</span>
              <strong>{{ receipt.tagName }}</strong>
              <span class="tag-receipt-time">回执时间 {{ receipt.createdAtText }}</span>
            </div>
            <p class="tag-receipt-result" data-testid="tag-receipt-result">
              确认结果仍指向提交
              <code class="mono tag-commit-code" :data-testid="`tag-receipt-commit-${receipt.receiptId}`">{{ receipt.commitDisplay }}</code>
            </p>
            <dl class="tag-receipt-meta">
              <div>
                <dt>生效时刻</dt>
                <dd class="mono" :data-testid="`tag-effective-time-${receipt.receiptId}`">{{ receipt.effectiveText }}</dd>
              </div>
              <div>
                <dt>标签记录</dt>
                <dd>#{{ receipt.rowId ?? '—' }}</dd>
              </div>
              <div>
                <dt>回执号</dt>
                <dd class="mono">{{ receipt.receiptId }}</dd>
              </div>
            </dl>
            <p class="tag-receipt-message">{{ receipt.message }}</p>
            <button
              class="btn"
              type="button"
              :data-testid="`tag-view-path-${receipt.sessionId}`"
              @click="emitResumeById(receipt.sessionId)"
            >
              查看原录入路径
            </button>
          </template>

          <template v-else>
            <div class="tag-receipt-head">
              <span class="badge badge-red" :data-testid="`tag-receipt-status-${receipt.receiptId}`">未受理 · 资格失效</span>
              <strong>{{ receipt.tagName }}</strong>
              <span class="tag-receipt-time">退回时间 {{ receipt.createdAtText }}</span>
            </div>
            <div class="tag-conflict-reason" data-testid="tag-conflict-reason">
              <span class="tag-reason-label">退回原因（针对原提交）</span>
              <p :data-testid="`tag-conflict-reason-text-${receipt.receiptId}`">{{ receipt.reason }}</p>
            </div>
            <dl class="tag-conflict-commits">
              <div class="tag-commit-pair">
                <dt>原提交 A</dt>
                <dd>
                  <code class="mono tag-commit-code" :data-testid="`tag-original-commit-${receipt.receiptId}`">{{ receipt.originalCommitDisplay }}</code>
                </dd>
              </div>
              <div class="tag-commit-pair">
                <dt>重新登记的提交 B</dt>
                <dd>
                  <code class="mono tag-commit-code" :data-testid="`tag-current-commit-${receipt.receiptId}`">{{ receipt.currentCommitDisplay ?? '同名记录已撤回' }}</code>
                </dd>
              </div>
            </dl>
            <p class="tag-protect-note" data-testid="tag-protect-note">
              已有 B 结果保持原样，旧表单不会覆盖它；核对退回原因后重新确认，才可能为最新提交办理。
            </p>
            <button
              class="btn primary"
              type="button"
              :data-testid="`tag-reconfirm-${receipt.sessionId}`"
              @click="emitResumeById(receipt.sessionId)"
            >
              重新确认
            </button>
          </template>
        </li>
      </ul>
    </section>
  </aside>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { collectReceipts, isUnfinishedSession, type TagRegistrationSession } from '@/domain/tag-registration'

const props = defineProps<{
  sessions: TagRegistrationSession[]
  confirmedCount: number
  loading?: boolean
  confirmingId?: string | null
}>()

const emit = defineEmits<{
  (event: 'continue-latest'): void
  (event: 'resume', session: TagRegistrationSession): void
  (event: 'confirm', session: TagRegistrationSession): void
  (event: 'discard', session: TagRegistrationSession): void
}>()

const draftSessions = computed(() =>
  props.sessions.filter(isUnfinishedSession).sort((a, b) => b.updatedAt - a.updatedAt),
)
const conflictedCount = computed(() => props.sessions.filter((s) => s.status === 'conflicted').length)
const receipts = computed(() => collectReceipts(props.sessions))
const latestResolution = computed<{ accepted: boolean; text: string } | null>(() => {
  const latest = receipts.value[0]
  if (!latest) return null
  if (latest.accepted) {
    return {
      accepted: true,
      text: `最近一次确认已受理：标签「${latest.tagName}」结果指向提交 ${latest.commitDisplay}，生效时刻 ${latest.effectiveText ?? '—'}，可在下方回执复核。`,
    }
  }
  return {
    accepted: false,
    text: `最近一次确认冲突退回：标签「${latest.tagName}」针对原提交 ${latest.originalCommitDisplay ?? latest.commitDisplay} 的资格失效，退回原因见下方回执，草稿已保留。`,
  }
})

function emitResumeById(sessionId: string) {
  const session = props.sessions.find((item) => item.id === sessionId)
  if (session) emit('resume', session)
}
</script>

<style scoped>
.tag-resume-panel {
  background: #fff;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 12px;
  padding: 16px 18px;
  margin: 14px 0 16px;
  border-left: 4px solid #175849;
}
.tag-resume-head {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 16px;
  flex-wrap: wrap;
}
.tag-resume-intro h3 {
  margin: 0 0 6px;
  font-size: 17px;
  color: #163e32;
}
.tag-resume-intro p {
  margin: 0;
  font-size: 13px;
  color: var(--muted, #50665e);
  line-height: 1.7;
  max-width: 760px;
}
.tag-resume-entry {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 6px;
}
.tag-continue-btn {
  font-size: 15px;
  padding: 10px 22px;
  min-height: 44px;
  white-space: nowrap;
}
.tag-entry-hint {
  color: var(--muted, #50665e);
  font-size: 11px;
}
.tag-count-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 12px 0 4px;
}
.tag-latest-resolution {
  margin: 10px 0 0;
  padding: 10px 12px;
  border-radius: 8px;
  font-size: 13px;
  line-height: 1.7;
}
.tag-latest-resolution.is-ok {
  background: #e7f4ec;
  color: #166534;
  border: 1px solid #b7e0c6;
}
.tag-latest-resolution.is-bad {
  background: #fdeceb;
  color: #9b1c12;
  border: 1px solid #f3c2bd;
}
.tag-draft-box,
.tag-receipt-box {
  margin-top: 14px;
}
.tag-draft-box h4,
.tag-receipt-box h4 {
  margin: 0 0 8px;
  font-size: 14px;
  color: #344e40;
}
.tag-empty {
  margin: 0;
  padding: 14px;
  border: 1px dashed var(--border, #cfdbd5);
  border-radius: 8px;
  color: var(--muted, #50665e);
  font-size: 13px;
  background: #f8faf8;
}
.tag-session-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 10px;
}
.tag-session-card {
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 10px;
  padding: 12px;
  background: #fbfdfb;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tag-session-card[data-status='conflicted'] {
  border-color: #e6a79f;
  background: #fff8f7;
}
.tag-session-title {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.tag-session-title strong {
  font-size: 15px;
  word-break: break-all;
}
.tag-session-fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 12px;
  margin: 0;
}
.tag-session-fields div {
  min-width: 0;
}
.tag-session-fields dt {
  font-size: 11px;
  color: var(--muted, #50665e);
}
.tag-session-fields dd {
  margin: 2px 0 0;
  font-size: 12px;
  word-break: break-all;
}
.tag-card-reason {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: #9b1c12;
  background: #fdeceb;
  border-radius: 6px;
  padding: 8px;
}
.tag-reason-label {
  font-weight: 700;
}
.tag-session-actions {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-top: auto;
}
.tag-session-actions .btn {
  min-height: 36px;
  padding: 5px 12px;
  font-size: 13px;
}
.tag-receipt-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.tag-receipt-card {
  border-radius: 10px;
  border: 1px solid var(--border, #cfdbd5);
  padding: 12px 14px;
}
.tag-receipt-card.is-accepted {
  background: #f3faf5;
  border-color: #b7e0c6;
}
.tag-receipt-card.is-conflict {
  background: #fff7f6;
  border-color: #f0bdb6;
}
.tag-receipt-head {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.tag-receipt-head strong {
  font-size: 15px;
  word-break: break-all;
}
.tag-receipt-time {
  margin-left: auto;
  font-size: 11px;
  color: var(--muted, #50665e);
}
.tag-receipt-result {
  margin: 8px 0 0;
  font-size: 13px;
  line-height: 1.7;
}
.tag-commit-code {
  background: #eef2f0;
  border: 1px solid var(--border, #cfdbd5);
  border-radius: 5px;
  padding: 1px 6px;
  font-size: 12px;
  word-break: break-all;
}
.tag-receipt-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  margin: 8px 0 0;
}
.tag-receipt-meta dt,
.tag-conflict-commits dt {
  font-size: 11px;
  color: var(--muted, #50665e);
}
.tag-receipt-meta dd,
.tag-conflict-commits dd {
  margin: 2px 0 0;
  font-size: 13px;
}
.tag-receipt-message,
.tag-protect-note {
  margin: 8px 0 0;
  font-size: 12px;
  line-height: 1.7;
  color: #3f554c;
}
.tag-conflict-reason {
  margin-top: 8px;
  background: #fdeceb;
  border: 1px solid #f3c2bd;
  border-radius: 8px;
  padding: 10px 12px;
}
.tag-conflict-reason .tag-reason-label {
  color: #9b1c12;
  font-size: 12px;
}
.tag-conflict-reason p {
  margin: 6px 0 0;
  font-size: 13px;
  line-height: 1.8;
  color: #7a1710;
}
.tag-conflict-commits {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 10px;
  margin: 10px 0 0;
}
.tag-commit-pair {
  min-width: 0;
}
.tag-receipt-card .btn {
  margin-top: 10px;
  min-height: 36px;
  padding: 5px 14px;
  font-size: 13px;
}
@media (max-width: 720px) {
  .tag-resume-entry {
    align-items: stretch;
    width: 100%;
  }
  .tag-continue-btn {
    width: 100%;
  }
  .tag-entry-hint {
    text-align: center;
  }
}
</style>
