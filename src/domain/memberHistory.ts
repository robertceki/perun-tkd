import type { Child, ClubData } from './types'

export function memberHistoryIds(data: ClubData, member: Child) {
  const previousIds = member.registration_number
    ? (data.retiredMemberIdentities ?? [])
      .filter(entry => entry.registration_number === member.registration_number)
      .sort((a, b) => a.retired_at.localeCompare(b.retired_at))
      .map(entry => entry.child_id)
    : []
  return [...previousIds, member.id]
}

export function memberFeeMonths(data: ClubData, member: Child) {
  const order = new Map(memberHistoryIds(data, member).map((id, index) => [id, index]))
  const fees = (data.membershipFees ?? []).filter(row => order.has(row.child_id))
    .sort((a, b) => (order.get(a.child_id) ?? 0) - (order.get(b.child_id) ?? 0))
  return new Map(fees.map(row => [row.fee_month, row.paid_on]))
}
