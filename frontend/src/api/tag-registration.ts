import { saveRows } from '@/data/local-store'
import {
  loadTagSessions,
  persistTagSessions,
  readFreshTagRows,
  removeTagSession,
  upsertTagSession,
} from '@/data/tag-session-store'
import type { EntryRow } from '@/data/types'
import { FIELDS as TAG_FIELDS } from '@/domain/tag'
import {
  TAG_CONFIRM_LATENCY_MS,
  collectReceipts,
  planTagConfirmation,
  sessionFromValues,
  type TagConfirmReceipt,
  type TagRegistrationSession,
} from '@/domain/tag-registration'

export type TagConfirmResult = {
  ok: boolean
  /** accepted / idempotent 表示已受理；conflicted 表示核对出冲突退回；invalid 表示表单校验未过。 */
  outcome: 'accepted' | 'idempotent' | 'conflicted' | 'invalid'
  message: string
  errors?: string[]
  receipt?: TagConfirmReceipt
  session?: TagRegistrationSession
  sessions: TagRegistrationSession[]
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** 自动保存一次正在填写的路径；sessionId 为空时按当前内容新建路径。 */
export function saveTagDraftValues(
  sessionId: string | null,
  values: Record<string, string>,
): { session: TagRegistrationSession; sessions: TagRegistrationSession[] } {
  const sessions = loadTagSessions()
  const existing = sessionId ? sessions.find((item) => item.id === sessionId) : undefined
  const session = sessionFromValues(values, existing)
  // 已经受理的路径被继续修改后，重新回到「填写中」，但历史回执保留可查。
  if (session.status === 'accepted' && existing && JSON.stringify(existing.values) !== JSON.stringify(session.values)) {
    session.status = 'editing'
  }
  const next = upsertTagSession(session)
  return { session, sessions: next }
}

export function discardTagSession(id: string): TagRegistrationSession[] {
  return removeTagSession(id)
}

export function getTagRegistrationState(): {
  sessions: TagRegistrationSession[]
  receipts: TagConfirmReceipt[]
} {
  const sessions = loadTagSessions()
  return { sessions, receipts: collectReceipts(sessions) }
}

function buildConfirmedEntry(values: Record<string, string>, id: number, receipt: TagConfirmReceipt): EntryRow {
  const fields = Object.fromEntries(
    TAG_FIELDS.map((field) => [field, String(values[field] ?? '').trim()]),
  )
  return {
    id,
    ...fields,
    status: '已确认',
    pending: false,
    abnormal: false,
    tagReceiptId: receipt.receiptId,
    tagSessionId: receipt.sessionId,
    tagEffectiveAt: receipt.effectiveAt ?? new Date().toISOString(),
  }
}

/**
 * 应用一次核对决策：受理类决策才写台账；冲突决策只更新路径回执，
 * 绝不改动任何已有标签行（尤其不能覆盖另一条路径已登记的 B 结果）。
 */
function applyDecision(
  session: TagRegistrationSession,
  values: Record<string, string>,
  decision: ReturnType<typeof planTagConfirmation>,
): TagConfirmResult {
  const sessions = loadTagSessions()

  if (decision.kind === 'invalid') {
    session.status = session.lastReceipt?.accepted ? 'accepted' : 'editing'
    const next = upsertTagSession(session)
    return {
      ok: false,
      outcome: 'invalid',
      message: `表单校验未通过：${decision.errors.join('、')}`,
      errors: decision.errors,
      session,
      sessions: next,
    }
  }

  if (decision.kind === 'idempotent') {
    session.lastReceipt = decision.receipt
    if (!session.receipts.some((item) => item.receiptId === decision.receipt.receiptId)) {
      session.receipts.push(decision.receipt)
    }
    session.status = 'accepted'
    const next = upsertTagSession(session)
    return {
      ok: true,
      outcome: 'idempotent',
      message: decision.receipt.message,
      receipt: decision.receipt,
      session,
      sessions: next,
    }
  }

  if (decision.kind === 'conflict') {
    const receipt = decision.receipt
    session.lastReceipt = receipt
    session.receipts.push(receipt)
    session.status = 'conflicted'
    const next = upsertTagSession(session)
    // 关键约束：冲突时不写 tag 台账，旧 A 表单无法覆盖已有的 B 记录。
    return {
      ok: true,
      outcome: 'conflicted',
      message: receipt.reason ?? receipt.message,
      receipt,
      session,
      sessions: next,
    }
  }

  // 受理类：accept-create / accept-existing
  const receipt = decision.receipt
  const rows = readFreshTagRows()

  if (decision.kind === 'accept-create') {
    const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
    const entry = buildConfirmedEntry(values, id, receipt)
    receipt.rowId = id
    saveRows('tag', [...rows, entry])
  } else {
    const targetIndex = rows.findIndex((row) => Number(row.id) === Number(decision.row.id))
    if (targetIndex >= 0) {
      const current = rows[targetIndex]
      const updated: EntryRow = decision.confirmRow
        ? { ...current, status: '已确认', pending: false, abnormal: false }
        : { ...current }
      // 只补充确认溯源戳，不用旧表单字段覆盖记录本身。
      if (!updated.tagReceiptId) updated.tagReceiptId = receipt.receiptId
      if (!updated.tagEffectiveAt && receipt.effectiveAt) updated.tagEffectiveAt = receipt.effectiveAt
      updated.tagSessionId = session.id
      rows[targetIndex] = updated
      saveRows('tag', [...rows])
    }
    receipt.rowId = Number(decision.row.id)
  }

  session.lastReceipt = receipt
  session.receipts.push(receipt)
  session.status = 'accepted'
  const next = upsertTagSession(session)
  return {
    ok: true,
    outcome: 'accepted',
    message: receipt.message,
    receipt,
    session,
    sessions: next,
  }
}

/**
 * 确认一条登记路径。带一个很短的加载窗口以呈现「登记入口加载 / 确认中」；
 * 核对发生在延迟之后并读取最新台账，因此窗口内另一人的撤回 + B 重登记
 * 也能被正确辨认。调用方即使在等待期间切走页面，落盘仍会完成。
 */
export async function confirmTagRegistration(input: {
  sessionId?: string | null
  values: Record<string, string>
}): Promise<TagConfirmResult> {
  const values = Object.fromEntries(TAG_FIELDS.map((field) => [field, String(input.values[field] ?? '')]))
  const sessions = loadTagSessions()
  let session = input.sessionId ? sessions.find((item) => item.id === input.sessionId) : undefined
  if (!session) {
    session = sessionFromValues(values)
    upsertTagSession(session)
  } else {
    session = sessionFromValues(values, session)
  }
  session.status = 'confirming'
  upsertTagSession(session)

  await delay(TAG_CONFIRM_LATENCY_MS)

  const rows = readFreshTagRows()
  const decision = planTagConfirmation({ session, values, rows })
  return applyDecision(session, values, decision)
}

/**
 * 页面（重新）加载时，把停留在「确认中」的路径按当前台账补做一次核对，
 * 覆盖「点过确认后入口仍在加载就切走 / 刷新」的情形。
 */
export function recoverPendingTagConfirmations(): TagRegistrationSession[] {
  const sessions = loadTagSessions()
  for (const session of sessions) {
    if (session.status !== 'confirming') continue
    const rows = readFreshTagRows()
    const decision = planTagConfirmation({ session, values: session.values, rows })
    applyDecision(session, session.values, decision)
  }
  return loadTagSessions()
}
