import { Effect } from 'effect'
import type { BoardVisit } from './contracts.ts'

const KEEP_MS = 60_000
const KEEP_COUNT = 100

let lastIssued = 0

export const VISIT_OPERATIONS = new Set([
  'backlog.split',
  'backlog.create',
  'backlog.update',
  'backlog.move',
  'backlog.capture',
  'backlog.triage',
  'backlog.reorder',
  'backlog.done',
  'backlog.comment',
  'backlog.remove',
  'backlog.claim',
  'backlog.release',
  'backlog.start',
])

export const makeVisitLog = Effect.sync(() => {
  let change = Math.max(Date.now(), lastIssued)
  let visits: Array<BoardVisit> = []

  const prune = (now: number) => {
    visits = visits.filter(visit => now - visit.at <= KEEP_MS)
    if (visits.length > KEEP_COUNT) visits = visits.slice(visits.length - KEEP_COUNT)
  }

  return {
    record: (thread: string) => {
      const at = Date.now()
      change += 1
      lastIssued = change
      visits.push({ thread, change, at })
      prune(at)
    },
    recent: (now = Date.now()) => {
      prune(now)
      return visits.map(visit => ({ ...visit }))
    },
    clear: () => {
      visits = []
    },
  }
})
