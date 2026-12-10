import type { EntryRow } from '@/data/types'
import { FIELDS as TAG_FIELDS, validate as validateTag } from './tag'

/**
 * 构建标签「未完登记路径」领域逻辑。
 *
 * 一条登记路径（TagRegistrationSession）对应值班人在登记弹窗里录入的
 * 标签名称 / 绑定提交 / 创建时刻等内容，会自动持久化，切去构建产物页
 * 再回来仍可从「继续登记」入口加载原路径。
 *
 * 确认时不做盲目的状态覆盖，而是把当前路径与标签台账（tag 行）做一次
 * 带顺序的核对，区分两种结局：
 *  - accepted / idempotent：原确认已取得为某个提交（A）办理的资格，
 *    回执始终指向当时的提交并记录生效时刻，可复核；
 *  - conflicted：同名标签的原资格已失效（原记录被撤回且同名已重新登记
 *    到另一个提交 B，或同名已绑定别的提交），返回针对原提交的退回原因，
 *    旧表单保持为草稿，且绝不能覆盖已有的 B 结果。
 */

export const TAG_MODULE_KEY = 'tag'
export const TAG_SESSION_STORAGE_KEY = 'build-trace-desk:tag-registration-sessions:v1'

/** 确认动作的加载时长（毫秒），让「登记入口仍在加载」有明确的加载态。 */
export const TAG_CONFIRM_LATENCY_MS = 320
/** 继续登记入口加载原录入路径的时长（毫秒）。 */
export const TAG_RESUME_LATENCY_MS = 420

export type TagSessionStatus = 'editing' | 'confirming' | 'accepted' | 'conflicted'
export type TagReceiptOutcome = 'accepted' | 'idempotent' | 'conflicted'

export interface TagConfirmReceipt {
  receiptId: string
  sessionId: string
  /** 回执对应的标签名称（trim 后）。 */
  tagName: string
  /** 规范化（小写）后的提交 SHA，用于比较。 */
  commit: string
  /** 录入时的原始提交文本，用于展示。 */
  commitDisplay: string
  outcome: TagReceiptOutcome
  accepted: boolean
  /** 冲突代码，便于界面区分退回情形。 */
  reasonCode?:
    | 'TAG_SUPERSEDED_AFTER_WITHDRAWAL'
    | 'TAG_NAME_BOUND_TO_OTHER_COMMIT'
    | 'TAG_ORIGINAL_RECORD_WITHDRAWN'
  /** 面向值班人的退回原因（冲突时必有）。 */
  reason?: string
  /** 受理 / 冲突的一句话结论。 */
  message: string
  /** 受理生效时刻（ISO）。 */
  effectiveAt?: string
  /** 受理生效时刻的本地可读文本 YYYY-MM-DD HH:mm:ss。 */
  effectiveText?: string
  /** 受理后落账的标签记录 id。 */
  rowId?: number
  /** 冲突时的原提交（A）。 */
  originalCommit?: string
  originalCommitDisplay?: string
  /** 冲突时同名新登记的提交（B）。 */
  currentCommit?: string
  currentCommitDisplay?: string
  counterpartRowId?: number
  withdrawnRowId?: number
  withdrawnAtText?: string
  createdAt: string
  createdAtText: string
}

export interface TagRegistrationSession {
  id: string
  /** 与 modules.ts 中 tag.fields 对齐的完整表单值。 */
  values: Record<string, string>
  tagName: string
  /** 规范化（小写）后的提交 SHA，用于比较。 */
  commit: string
  /** 录入时的原始提交文本，用于展示。 */
  commitDisplay: string
  createdAtLabel: string
  status: TagSessionStatus
  /** 首次建立路径的毫秒时间戳。 */
  createdAt: number
  /** 最近一次内容 / 状态变更的毫秒时间戳。 */
  updatedAt: number
  savedText: string
  lastReceipt: TagConfirmReceipt | null
  receipts: TagConfirmReceipt[]
}

export type TagReconcileDecision =
  | { kind: 'invalid'; errors: string[] }
  | { kind: 'idempotent'; receipt: TagConfirmReceipt }
  | { kind: 'accept-create'; receipt: TagConfirmReceipt }
  | { kind: 'accept-existing'; receipt: TagConfirmReceipt; row: EntryRow; confirmRow: boolean }
  | { kind: 'conflict'; receipt: TagConfirmReceipt }

export function newSessionId(): string {
  return `TS-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
}

export function newReceiptId(): string {
  return `TAG-RCP-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`
}

export function normalizeCommit(value: string): string {
  return String(value ?? '').trim().toLowerCase()
}

export function formatDateTime(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

export function formatDate(date: Date = new Date()): string {
  return formatDateTime(date).slice(0, 10)
}

export function sessionFromValues(
  values: Record<string, string>,
  existing?: TagRegistrationSession,
): TagRegistrationSession {
  const now = Date.now()
  const trimmed: Record<string, string> = {}
  for (const field of TAG_FIELDS) trimmed[field] = String(values[field] ?? '').trim()
  return {
    id: existing?.id ?? newSessionId(),
    values: { ...(existing?.values ?? {}), ...trimmed },
    tagName: trimmed['标签名称'] ?? '',
    commit: normalizeCommit(trimmed['绑定提交'] ?? ''),
    commitDisplay: trimmed['绑定提交'] ?? '',
    createdAtLabel: trimmed['创建时刻'] ?? '',
    status: existing?.status ?? 'editing',
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    savedText: formatDateTime(new Date(now)),
    lastReceipt: existing?.lastReceipt ?? null,
    receipts: existing?.receipts ?? [],
  }
}

function buildReceiptBase(params: {
  sessionId: string
  tagName: string
  commitDisplay: string
  now: Date
}): TagConfirmReceipt {
  return {
    receiptId: newReceiptId(),
    sessionId: params.sessionId,
    tagName: params.tagName,
    commit: normalizeCommit(params.commitDisplay),
    commitDisplay: params.commitDisplay.trim(),
    outcome: 'accepted',
    accepted: true,
    message: '',
    createdAt: params.now.toISOString(),
    createdAtText: formatDateTime(params.now),
  }
}

function rowCommit(row: EntryRow): string {
  return normalizeCommit(String(row['绑定提交'] ?? ''))
}

function rowTimeText(row: EntryRow): string | undefined {
  const raw = String(row.withdrawnAt ?? row.lastActionAt ?? '')
  if (!raw) return undefined
  const d = new Date(raw)
  return Number.isNaN(d.getTime()) ? undefined : formatDateTime(d)
}

/**
 * 纯核对函数：根据当前表单值与标签台账，决定这次确认的结局。
 * 不做任何落盘；落盘由 api/tag-registration.ts 统一完成。
 */
export function planTagConfirmation(input: {
  session: TagRegistrationSession
  values: Record<string, string>
  rows: EntryRow[]
  now?: Date
}): TagReconcileDecision {
  const now = input.now ?? new Date()
  const values = input.values
  const errors = validateTag(values)
  if (errors.length) return { kind: 'invalid', errors }

  const tagName = String(values['标签名称'] ?? '').trim()
  const commitDisplay = String(values['绑定提交'] ?? '').trim()
  const commit = normalizeCommit(commitDisplay)
  const session = input.session

  // 1) 同一条路径此前已经就「同一标签 + 同一提交」取得受理回执：
  //    无论台账之后发生过撤回 / 重登记，原确认结果仍指向 A，
  //    生效时刻以回执为准，不被后续动作改写。
  const prior = session.lastReceipt
  if (
    prior?.accepted &&
    prior.tagName === tagName &&
    normalizeCommit(prior.commit) === commit
  ) {
    return { kind: 'idempotent', receipt: prior }
  }

  const sameNameRows = input.rows.filter((row) => String(row['标签名称'] ?? '').trim() === tagName)
  const activeRows = sameNameRows.filter((row) => String(row.status) !== '已撤回')
  const withdrawnRows = sameNameRows.filter((row) => String(row.status) === '已撤回')

  // 2) 台账里已有同名且同提交（A）的在档记录：把它推进 / 保持为已确认，
  //    并复核最早生效时刻；不替换记录里的任何业务字段。
  const matchingRow = activeRows.find((row) => rowCommit(row) === commit)
  if (matchingRow) {
    const existingEffective = String(matchingRow.tagEffectiveAt ?? '')
    const effectiveDate = existingEffective ? new Date(existingEffective) : now
    const receipt = buildReceiptBase({ sessionId: session.id, tagName, commitDisplay, now })
    receipt.effectiveAt = (Number.isNaN(effectiveDate.getTime()) ? now : effectiveDate).toISOString()
    receipt.effectiveText = formatDateTime(
      Number.isNaN(effectiveDate.getTime()) ? now : effectiveDate,
    )
    receipt.rowId = Number(matchingRow.id)
    const alreadyConfirmed = String(matchingRow.status) === '已确认'
    receipt.outcome = alreadyConfirmed && matchingRow.tagReceiptId ? 'idempotent' : 'accepted'
    receipt.accepted = true
    receipt.message =
      receipt.outcome === 'idempotent'
        ? `标签「${tagName}」对提交 ${commitDisplay} 的确认此前已受理，结果仍指向 ${commitDisplay}，生效时刻 ${receipt.effectiveText}；已有结果保持不变。`
        : `标签「${tagName}」已取得为提交 ${commitDisplay} 办理的资格，确认受理，生效时刻 ${receipt.effectiveText}。`
    return {
      kind: 'accept-existing',
      receipt,
      row: matchingRow,
      confirmRow: String(matchingRow.status) !== '已确认',
    }
  }

  // 3) 核对当前路径提交与同名台账的关系：
  //    a) 存在同名且绑定「别的提交」的在档记录（如 B 已登记）→ 当前 A 路径冲突；
  //       若当前提交对应的原记录还在撤回名单里，就是「撤回 A 后重登记 B」的取代情形。
  //    b) 没有别的在档绑定，但当前提交自己的同名记录已被撤回 → 原资格失效，退回。
  //    c) 同名记录全部撤回且都不对应本次提交（如撤回 A 后正当重登记到 B）→ 放行受理。
  const otherCommitRow = activeRows.find((row) => rowCommit(row) !== commit)
  const withdrawnMatching = withdrawnRows.find((row) => rowCommit(row) === commit)

  if (otherCommitRow || withdrawnMatching) {
    const receipt = buildReceiptBase({ sessionId: session.id, tagName, commitDisplay, now })
    receipt.accepted = false
    receipt.outcome = 'conflicted'
    receipt.originalCommit = commit
    receipt.originalCommitDisplay = commitDisplay
    if (withdrawnMatching) {
      receipt.withdrawnRowId = Number(withdrawnMatching.id)
      receipt.withdrawnAtText = rowTimeText(withdrawnMatching)
    }
    if (otherCommitRow) {
      receipt.currentCommit = rowCommit(otherCommitRow)
      receipt.currentCommitDisplay = String(otherCommitRow['绑定提交'] ?? '').trim()
      receipt.counterpartRowId = Number(otherCommitRow.id)
    }

    if (otherCommitRow && withdrawnMatching) {
      receipt.reasonCode = 'TAG_SUPERSEDED_AFTER_WITHDRAWAL'
    } else if (otherCommitRow) {
      receipt.reasonCode = 'TAG_NAME_BOUND_TO_OTHER_COMMIT'
    } else {
      receipt.reasonCode = 'TAG_ORIGINAL_RECORD_WITHDRAWN'
    }

    const clauses: string[] = []
    if (withdrawnMatching) {
      const when = receipt.withdrawnAtText ? `（撤回时刻 ${receipt.withdrawnAtText}）` : ''
      clauses.push(
        `同名标签「${tagName}」的原记录 #${withdrawnMatching.id}（原提交 ${String(withdrawnMatching['绑定提交'] ?? '').trim()}，状态「已撤回」）${when}已撤回`,
      )
    }
    if (otherCommitRow) {
      clauses.push(
        `同名标签已有记录 #${otherCommitRow.id}（状态「${String(otherCommitRow.status)}」）重新登记到提交 ${receipt.currentCommitDisplay}`,
      )
    }
    const tail =
      receipt.reasonCode === 'TAG_ORIGINAL_RECORD_WITHDRAWN'
        ? `原提交 ${commitDisplay} 对应的原资格已失效，本次确认未获受理。请按最新提交路径核对后重新确认；旧表单内容仅保留为草稿。`
        : `针对原提交 ${commitDisplay} 的确认未取得受理资格，只能留稿继续工作。请查看退回原因并重新确认；已有提交 ${receipt.currentCommitDisplay ?? ''} 的结果不会被旧表单覆盖。`
    receipt.reason = `${clauses.join('；')}。${tail}`
    receipt.message = `同名标签冲突：原提交 ${commitDisplay} 的确认被退回，${
      receipt.currentCommitDisplay ? `同名新登记指向提交 ${receipt.currentCommitDisplay}。` : '同名原记录已撤回。'
    }`
    return { kind: 'conflict', receipt }
  }

  // 4) 同名标签不存在任何记录：全新受理，落一条「已确认」台账。
  const receipt = buildReceiptBase({ sessionId: session.id, tagName, commitDisplay, now })
  receipt.outcome = 'accepted'
  receipt.effectiveAt = now.toISOString()
  receipt.effectiveText = formatDateTime(now)
  receipt.message = `标签「${tagName}」已取得为提交 ${commitDisplay} 办理的资格，确认受理，生效时刻 ${receipt.effectiveText}。`
  return { kind: 'accept-create', receipt }
}

/** 把会话状态压成界面用的摘要计数。 */
export function isUnfinishedSession(session: TagRegistrationSession): boolean {
  return session.status === 'editing' || session.status === 'conflicted' || session.status === 'confirming'
}

/** 汇总全部回执（新的在前），供「确认结果与生效复核」列表使用。 */
export function collectReceipts(sessions: TagRegistrationSession[]): TagConfirmReceipt[] {
  return sessions
    .flatMap((session) => session.receipts)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0))
}
