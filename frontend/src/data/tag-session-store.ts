import { refreshStorage } from './local-store'
import type { EntryRow } from './types'
import {
  TAG_SESSION_STORAGE_KEY,
  type TagRegistrationSession,
} from '@/domain/tag-registration'

/**
 * 构建标签「未完登记路径」的本地持久化。
 * 与台账数据 build-trace-desk:entries 分开存放：
 * 台账是已落账的标签记录，这里是尚未走完确认的录入路径 / 回执。
 */

function readRawSessions(): TagRegistrationSession[] {
  if (typeof window === 'undefined' || !window.localStorage) return []
  const raw = window.localStorage.getItem(TAG_SESSION_STORAGE_KEY)
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is TagRegistrationSession =>
        !!item && typeof item === 'object' && typeof (item as TagRegistrationSession).id === 'string',
    )
  } catch {
    return []
  }
}

export function loadTagSessions(): TagRegistrationSession[] {
  return readRawSessions()
}

export function persistTagSessions(sessions: TagRegistrationSession[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  window.localStorage.setItem(TAG_SESSION_STORAGE_KEY, JSON.stringify(sessions))
}

export function upsertTagSession(session: TagRegistrationSession): TagRegistrationSession[] {
  const sessions = readRawSessions()
  const index = sessions.findIndex((item) => item.id === session.id)
  if (index >= 0) sessions[index] = session
  else sessions.push(session)
  persistTagSessions(sessions)
  return sessions
}

export function removeTagSession(id: string): TagRegistrationSession[] {
  const sessions = readRawSessions().filter((item) => item.id !== id)
  persistTagSessions(sessions)
  return sessions
}

/**
 * 读取最新的标签台账行：先把 localStorage 重新读进缓存，
 * 保证核对时能看到另一个标签页 / 另一次操作刚写入的撤回与 B 重登记。
 */
export function readFreshTagRows(): EntryRow[] {
  const latest = refreshStorage()
  return latest.tag ?? []
}
