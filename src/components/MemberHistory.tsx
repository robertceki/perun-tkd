import { Button, Dialog, DialogActions, DialogContent, DialogTitle, List, ListItem, ListItemText, Typography } from '@mui/material'
import type { Child, ClubData } from '../domain/types'
import { memberHistoryIds } from '../domain/memberHistory'
import { formatTime } from '../domain/validation'

export function MemberHistory({ member, data, close }: { member: Child; data: ClubData; close: () => void }) {
  const ids = new Set(memberHistoryIds(data, member))
  const sessions = new Map((data.sessions ?? []).map(session => [session.id, session]))
  const attendance = (data.attendance ?? []).filter(row => ids.has(row.child_id)).flatMap(row => {
    const session = sessions.get(row.session_id)
    return session ? [{ row, session }] : []
  }).sort((a, b) => b.session.starts_at_utc.localeCompare(a.session.starts_at_utc))
  const fees = (data.membershipFees ?? []).filter(row => ids.has(row.child_id) && row.paid_on)
    .sort((a, b) => b.fee_month.localeCompare(a.fee_month))
  return <Dialog open onClose={close} fullWidth maxWidth="sm" aria-labelledby="member-history-title">
    <DialogTitle id="member-history-title">Istorija člana</DialogTitle>
    <DialogContent>
      <Typography sx={{ mb: 1 }}>{member.first_name} {member.last_name}{member.registration_number && ' · ' + member.registration_number}</Typography>
      <Typography component="h3" variant="subtitle1">Prisustvo</Typography>
      {attendance.length ? <List dense>{attendance.map(({ row, session }) => <ListItem key={row.session_id + '/' + row.child_id} disableGutters>
        <ListItemText primary={session.session_date + ' · ' + formatTime(session.starts_at) + ' · ' + session.group_name}
          secondary={row.child_first_name + ' ' + row.child_last_name + ' · ' + (session.cancelled_at ? 'Otkazan trening' :
            row.present ? 'Prisutan' : session.completed_at ? 'Odsutan' : 'Nije potvrđeno') + (row.is_substitute ? ' · Zamena' : '')} />
      </ListItem>)}</List> : <Typography sx={{ mb: 1 }}>Nema sačuvanog prisustva.</Typography>}
      <Typography component="h3" variant="subtitle1">Uplate članarina</Typography>
      {fees.length ? <List dense>{fees.map(row => <ListItem key={row.child_id + '/' + row.fee_month} disableGutters>
        <ListItemText primary={row.fee_month.slice(0, 7) + ' · Plaćeno ' + row.paid_on} secondary={row.member_name} />
      </ListItem>)}</List> : <Typography>Nema evidentiranih uplata.</Typography>}
    </DialogContent>
    <DialogActions><Button autoFocus onClick={close}>Zatvori</Button></DialogActions>
  </Dialog>
}
