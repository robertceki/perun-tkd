import { allowsCompetitionEnrollment } from './competitorProfile'
import type { ClubData, SessionAttendance, TrainingSession } from './types'
import { memberHistoryIds } from './memberHistory'

export function groupRoster(data: ClubData, groupId: string) {
  const group = data.groups.find(item => item.id === groupId)
  if (!group) return []
  return data.children.filter(child => child.status === 'active' &&
    (child.main_group_id === group.id || child.competition_group_id === group.id) &&
    allowsCompetitionEnrollment(child, group))
}

export function plannedRoster(data: ClubData, term: { termId: string; date: string; startsAt: number }, today: string) {
  const childIds = new Set(data.assignments.filter(entry =>
    entry.term_id === term.termId && entry.valid_from <= term.date &&
    (!entry.valid_to || entry.valid_to >= term.date) &&
    (!entry.cancelled_at || Date.parse(entry.cancelled_at) > term.startsAt)
  ).map(entry => entry.child_id))
  const schedule = data.terms.find(item => item.id === term.termId)
  if (schedule && today && term.date >= today) {
    for (const child of groupRoster(data, schedule.group_id)) childIds.add(child.id)
  }
  return data.children.filter(child => childIds.has(child.id))
}

export function attendanceRosterChanges(data: ClubData, session: TrainingSession, rows: SessionAttendance[]) {
  const members = groupRoster(data, session.group_id)
  const identityIds = (ids: string[]) => new Set(data.children.filter(child => ids.includes(child.id))
    .flatMap(child => memberHistoryIds(data, child)))
  const eligible = identityIds([
    ...members.map(child => child.id),
    ...data.assignments.filter(entry => entry.term_id === session.term_id && entry.valid_from <= session.session_date &&
      (!entry.valid_to || entry.valid_to >= session.session_date) &&
      (!entry.cancelled_at || Date.parse(entry.cancelled_at) > Date.parse(session.starts_at_utc))).map(entry => entry.child_id),
  ])
  const rowIds = new Set(rows.map(row => row.child_id))
  return {
    additions: members.filter(child => !memberHistoryIds(data, child).some(id => rowIds.has(id))).map(child => child.id),
    removals: rows.filter(row => row.auto_roster && !row.present && !row.is_substitute && !eligible.has(row.child_id)).map(row => row.child_id),
  }
}
