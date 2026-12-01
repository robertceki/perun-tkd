import type { Locator, Page } from '@playwright/test'
import { test, expect, login, today, prior, fixtureIds, sessionId } from './fixtures'

test.use({ substituteOutsideGroup: true })

function openTime(scope: Page | Locator, time: string) {
  const name = new RegExp(time)
  return scope.getByRole('button', { name }).or(scope.getByRole('link', { name }))
}

test('home lists today in order and keeps attendance isolated across dates', async ({ page, calls }) => {
  await login(page)
  const navigation = page.getByRole('navigation', { name: /glavna navigacija/i })
  for (const name of ['Početna', 'Termini', 'Podešavanja']) {
    await expect(navigation.getByRole('button', { name, exact: true })).toBeVisible()
  }
  const main = page.getByRole('main')
  await expect(main.getByText(/16:00/).filter({ visible: true })).toHaveCount(0)
  await expect(main.getByText(/(?:17|18|20):00:00/).filter({ visible: true })).toHaveCount(0)
  for (const time of ['17:00', '18:00', '20:00']) await expect(openTime(main, time)).toBeVisible()
  const times = main.getByRole('button', { name: /(?:17|18|20):00/ })
    .or(main.getByRole('link', { name: /(?:17|18|20):00/ }))
  await expect(times).toHaveText([/17:00/, /18:00/, /20:00/])
  await openTime(main, '18:00').click()
  const presence = page.getByRole('checkbox', { name: /Ana Test/i })
  await expect(presence).toBeVisible()
  await expect(presence).not.toBeChecked()
  await presence.check()
  await expect(presence).toBeChecked()
  await presence.uncheck()
  await expect(presence).not.toBeChecked()
  await presence.check()

  await page.getByRole('button', { name: 'Dodaj zamenu' }).click()
  const select = page.getByRole('combobox', { name: 'Član', exact: true })
  await select.selectOption({ label: 'Iva Test' })
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click()
  const substitute = page.getByRole('checkbox', { name: /Iva Test/i })
  await expect(substitute).toHaveCount(1)
  await expect(substitute).not.toBeChecked()
  await expect(select).toHaveCount(0)
  await page.getByRole('button', { name: 'Dodaj zamenu' }).click()
  await expect(select.getByRole('option', { name: 'Iva Test' })).toHaveCount(0)
  await page.getByRole('button', { name: /Završi (prozivku|trening)/i }).click()
  await page.getByRole('dialog', { name: 'Završi prozivku?' }).getByRole('button', { name: 'Završi prozivku' }).click()
  await expect.poll(() => calls.filter(call => call.name === 'complete_session')).toHaveLength(1)
  await expect(main.getByText(/odgovorni trener|created_by|updated_by|poslednja izmena/i).filter({ visible: true })).toHaveCount(0)
  await page.reload()
  if (!await presence.isVisible()) await openTime(main, '18:00').click()
  await expect(presence).toBeChecked()
  await expect(substitute).toHaveCount(1)
  await substitute.check()
  await expect(substitute).toBeChecked()

  await navigation.getByRole('button', { name: 'Termini', exact: true }).click()
  await page.getByLabel(/^(?:Izaberite |Izabrani )?datum$/i).filter({ visible: true }).fill(prior)
  await openTime(main, '18:00').click()
  await expect(presence).toBeVisible()
  await expect(presence).not.toBeChecked()
  await expect(substitute).toHaveCount(0)
  await page.getByRole('button', { name: 'Nazad na termine' }).click()
  await page.getByLabel('Datum', { exact: true }).filter({ visible: true }).fill('2026-06-22')
  await expect(main.getByText('Nema termina za izabrani datum.')).toBeVisible()
  expect(calls.filter(call => call.name === 'ensure_session').map(call => call.args)).toEqual(expect.arrayContaining([
    { p_session_date: today, p_term_id: fixtureIds.started },
  ]))
  expect(calls.some(call => call.name === 'ensure_session' && call.args.p_session_date === prior)).toBe(false)
  expect(calls.filter(call => call.name === 'set_presence').map(call => call.args)).toEqual([
    { p_session_id: sessionId(fixtureIds.started, today), p_child_id: fixtureIds.ana, p_present: true },
    { p_session_id: sessionId(fixtureIds.started, today), p_child_id: fixtureIds.ana, p_present: false },
    { p_session_id: sessionId(fixtureIds.started, today), p_child_id: fixtureIds.ana, p_present: true },
    { p_session_id: sessionId(fixtureIds.started, today), p_child_id: fixtureIds.iva, p_present: true },
  ])
})

test('creates a past roll call only after explicit confirmation', async ({ page, calls }) => {
  await login(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Termini', exact: true }).click()
  const date = page.getByLabel('Datum', { exact: true }).filter({ visible: true })
  const main = page.getByRole('main')
  const pastDate = '2026-06-22'
  await date.fill(pastDate)
  const pastCreates = () => calls.filter(call => call.name === 'ensure_session' && call.args.p_session_date === pastDate)
  await expect(main.getByText('Nema termina za izabrani datum.')).toBeVisible()
  expect(pastCreates()).toEqual([])
  await main.getByRole('button', { name: 'Naknadno evidentiraj trening' }).click()
  await openTime(main, '18:00').click()
  await expect(main.getByText('Ana Test', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(main.getByRole('checkbox')).toHaveCount(0)
  const open = main.getByRole('button', { name: 'Otvori naknadnu prozivku' })
  const dialog = page.getByRole('dialog', { name: 'Naknadno evidentiraj trening?' })
  await open.click()
  await expect(dialog).toContainText('18:00')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(pastCreates()).toEqual([])
  await open.click()
  await dialog.getByRole('button', { name: 'Otvori prozivku' }).click()
  const presence = main.getByRole('checkbox', { name: /Ana Test/ })
  await expect(presence).toBeVisible()
  await expect(main.getByRole('checkbox', { name: /Iva Test/ })).toHaveCount(0)
  expect(pastCreates().map(call => call.args)).toEqual([{ p_session_date: pastDate, p_term_id: fixtureIds.started }])
  await main.getByRole('button', { name: 'Nazad na termine' }).click()
  await openTime(main, '18:00').click()
  await expect(presence).toBeVisible()
  expect(pastCreates()).toHaveLength(1)
})

test('finds a member from another group and adds them as a regular historical attendee', async ({ page, calls }) => {
  await login(page)
  const main = page.getByRole('main')
  await expect(main.getByRole('button', { name: 'Dodaj redovnog člana' })).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'Termini', exact: true }).click()
  await page.getByLabel('Datum', { exact: true }).filter({ visible: true }).fill(prior)
  await openTime(main, '18:00').click()
  await main.getByRole('button', { name: 'Dodaj redovnog člana' }).click()
  const search = main.getByRole('combobox', { name: 'Pretraži članove po imenu ili registarskom broju' })
  await search.fill('Ana')
  await expect(page.getByText('Nema dostupnih članova')).toBeVisible()
  await search.fill('0008/a')
  await page.getByRole('option', { name: /Iva Test/ }).click()
  expect(calls.filter(call => call.name === 'add_historical_attendee')).toHaveLength(0)
  await main.getByRole('button', { name: 'Dodaj člana', exact: true }).click()
  await expect(main.getByRole('checkbox', { name: 'Iva Test', exact: true })).not.toBeChecked()
  expect(calls.filter(call => call.name === 'add_historical_attendee').map(call => call.args)).toEqual([
    { p_session_id: sessionId(fixtureIds.started, prior), p_child_id: fixtureIds.iva },
  ])
  await main.getByRole('button', { name: 'Dodaj redovnog člana' }).click()
  await search.fill('Iva')
  await expect(page.getByText('Nema dostupnih članova')).toBeVisible()
  await page.keyboard.press('Escape')
  const remove = main.getByRole('button', { name: 'Ukloni sa prozivke: Iva Test' })
  await expect(main.getByRole('button', { name: 'Ukloni sa prozivke: Ana Test' })).toHaveCount(0)
  await remove.click()
  const confirm = page.getByRole('dialog', { name: 'Ukloni člana sa prozivke?' })
  await expect(confirm).toContainText('Iva Test')
  await confirm.getByRole('button', { name: 'Nazad' }).click()
  expect(calls.filter(call => call.name === 'remove_historical_attendee')).toHaveLength(0)
  await remove.click()
  await confirm.getByRole('button', { name: 'Ukloni', exact: true }).click()
  await expect(main.getByRole('checkbox', { name: 'Iva Test', exact: true })).toHaveCount(0)
  await expect(main.getByRole('checkbox', { name: 'Ana Test', exact: true })).toBeVisible()
  expect(calls.filter(call => call.name === 'remove_historical_attendee')).toHaveLength(1)
})

test('future preview and cancelled attendance are read-only', async ({ page, calls }) => {
  await login(page)
  const main = page.getByRole('main')
  await openTime(main, '20:00').click()
  await expect(main.getByText(/Prozivka se otvara u 19:00/)).toBeVisible()
  await expect(main.getByText('Ana Test', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(main.getByText('Iva Test', { exact: true }).filter({ visible: true })).toHaveCount(0)
  await expect(main.getByRole('checkbox')).toHaveCount(0)
  expect(calls.filter(call => call.name !== 'get_server_time')).toEqual([])

  const home = page.getByRole('navigation').getByRole('button', { name: 'Početna' })
  await home.click()
  await openTime(main, '18:00').click()
  await main.getByRole('button', { name: /Otkaži (trening|termin)/i }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Nazad' }).click()
  await main.getByRole('button', { name: /Otkaži (trening|termin)/i }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Otkaži', exact: true }).click()
  await expect(main.getByRole('status').filter({ hasText: /Trening je otkazan/i })).toBeVisible()
  const enabledControls = main.getByRole('checkbox', { disabled: false })
    .or(main.getByRole('button', { name: /Dodaj zamenu|Završi (prozivku|trening)/i, disabled: false }))
  await expect(enabledControls).toHaveCount(0)
  expect(calls.filter(call => call.name !== 'get_server_time')).toEqual([
    { name: 'ensure_session', args: { p_session_date: today, p_term_id: fixtureIds.started } },
    { name: 'cancel_session', args: { p_session_id: sessionId(fixtureIds.started, today) } },
  ])
})


for (const scenario of [
  { label: 'ordinary evening', date: today, time: '18:00:00', weekday: 1, before: '2026-07-06T14:59:00Z', opening: '2026-07-06T15:00:00Z', local: '17:00', openingDate: /6\.\s*7\.\s*(?:20)?26\./ },
  { label: 'across Belgrade midnight', date: today, time: '00:30:00', weekday: 1, before: '2026-07-05T21:29:00Z', opening: '2026-07-05T21:30:00Z', local: '23:30', openingDate: /5\.\s*7\.\s*(?:20)?26\./ },
  { label: 'across the Belgrade spring DST jump', date: '2026-03-29', time: '03:30:00', weekday: 7, before: '2026-03-29T00:29:00Z', opening: '2026-03-29T00:30:00Z', local: '01:30', openingDate: /29\.\s*3\.\s*(?:20)?26\./ },
]) {
  test.describe(scenario.label, () => {
    test.use({ initialTime: scenario.before, boundaryTerm: { time: scenario.time, weekday: scenario.weekday } })

    test('opens at the inclusive cutoff on the same page', async ({ page, calls, serverClock }) => {
      const before = new Date(scenario.before)
      await page.clock.install({ time: new Date(before.getTime() - 1000) })
      await login(page)
      const main = page.getByRole('main')
      await page.getByRole('navigation').getByRole('button', { name: 'Termini', exact: true }).click()
      await page.getByLabel(/^(?:Izaberite |Izabrani )?datum$/i).filter({ visible: true }).fill(scenario.date)
      await openTime(main, scenario.time.slice(0, 5)).click()
      const openingNotice = main.getByRole('status').filter({ hasText: /Prozivka se otvara u/ })
      await expect(openingNotice).toContainText(scenario.local)
      await expect(openingNotice).toContainText(scenario.openingDate)
      await expect(main.getByText('Ana Test', { exact: true }).filter({ visible: true })).toBeVisible()
      await expect(main.getByRole('checkbox')).toHaveCount(0)
      expect(calls.filter(call => call.name !== 'get_server_time')).toEqual([])

      serverClock.instant = scenario.opening
      await page.clock.runFor(60_000)
      const presence = main.getByRole('checkbox', { name: /Ana Test/ })
      await expect(presence).toBeEnabled()
      await expect(main.getByRole('button', { name: 'Otkaži trening' })).toHaveCount(0)
      expect(calls.filter(call => call.name === 'ensure_session')).toEqual([
        { name: 'ensure_session', args: { p_session_date: scenario.date, p_term_id: fixtureIds.started } },
      ])
    })
  })
}

test.describe('after opening and before start', () => {
  test.use({ initialTime: '2026-07-06T15:30:00Z' })

  test('saves attendance, adds a substitute and completes roll call', async ({ page, calls }) => {
    await login(page)
    const main = page.getByRole('main')
    await openTime(main, '18:00').click()
    await main.getByRole('checkbox', { name: /Ana Test/ }).check()
    await main.getByRole('button', { name: 'Dodaj zamenu' }).click()
    await main.getByRole('combobox', { name: 'Član', exact: true }).selectOption({ label: 'Iva Test' })
    await main.getByRole('button', { name: 'Dodaj', exact: true }).click()
    await expect(main.getByRole('checkbox', { name: /Iva Test/ })).toBeEnabled()
    await main.getByRole('button', { name: 'Završi prozivku' }).click()
    await page.getByRole('dialog', { name: 'Završi prozivku?' }).getByRole('button', { name: 'Završi prozivku' }).click()
    await expect(main.getByText('Prozivka je završena.')).toBeVisible()
    await expect(main.getByRole('button', { name: 'Otkaži trening' })).toHaveCount(0)
    expect(calls.filter(call => call.name !== 'get_server_time').map(call => call.name))
      .toEqual(['ensure_session', 'set_presence', 'add_substitute', 'complete_session'])
  })
})

test.describe('attendance with an expired medical exam', () => {
  test.use({ anaMedicalExamDate: '2026-01-05' })

  test('shows the warning and still records presence and completes the session', async ({ page, calls }) => {
    await login(page)
    const main = page.getByRole('main')
    await openTime(main, '18:00').click()
    const roster = main.getByRole('group', { name: 'Spisak prisustva' })
    await expect(roster.getByText('Lekarski pregled je istekao', { exact: true })).toBeVisible()
    const presence = roster.getByRole('checkbox', { name: 'Ana Test', exact: true })
    await presence.check()
    await expect(presence).toBeChecked()

    await main.getByRole('button', { name: 'Dodaj zamenu' }).click()
    const substitute = main.getByRole('combobox', { name: 'Član', exact: true })
    await substitute.selectOption({ label: 'Iva Test' })
    await main.getByRole('button', { name: 'Dodaj', exact: true }).click()
    await expect(roster.getByRole('checkbox', { name: /Iva Test/i })).toBeEnabled()
    await expect(roster.getByText('Lekarski pregled nije unet', { exact: true })).toBeVisible()

    await main.getByRole('button', { name: /Završi (prozivku|trening)/i }).click()
    await page.getByRole('dialog', { name: 'Završi prozivku?' }).getByRole('button', { name: 'Završi prozivku' }).click()
    await expect(main.getByText('Prozivka je završena.', { exact: true })).toBeVisible()
    const id = sessionId(fixtureIds.started, today)
    await expect.poll(() => calls.filter(call => call.name === 'complete_session')).toEqual([
      { name: 'complete_session', args: { p_session_id: id } },
    ])
    expect(calls.filter(call => call.name === 'set_presence')).toEqual([
      { name: 'set_presence', args: { p_session_id: id, p_child_id: fixtureIds.ana, p_present: true } },
    ])
  })
})

test.describe('attendance with a medical exam expiring tomorrow', () => {
  test.use({ anaMedicalExamDate: '2026-01-07' })

  test('shows the exact remaining day and allows recording presence', async ({ page, calls }) => {
    await login(page)
    const main = page.getByRole('main')
    await openTime(main, '18:00').click()
    const roster = main.getByRole('group', { name: 'Spisak prisustva' })
    await expect(roster.getByText('Lekarski pregled ističe za 1 dan', { exact: true })).toBeVisible()
    const presence = roster.getByRole('checkbox', { name: 'Ana Test', exact: true })
    await presence.check()
    await expect(presence).toBeChecked()
    await expect.poll(() => calls.filter(call => call.name === 'set_presence')).toEqual([
      { name: 'set_presence', args: { p_session_id: sessionId(fixtureIds.started, today), p_child_id: fixtureIds.ana, p_present: true } },
    ])
  })
})

test.describe('already-open group roster', () => {
  test.use({ initialTime: '2026-07-06T17:30:00Z', seedOpenRoster: true })

  test('adds an unassigned group member once and preserves recorded substitutes', async ({ page, calls }) => {
    await login(page)
    const main = page.getByRole('main')
    await openTime(main, '20:00').click()
    await expect(main.getByRole('checkbox', { name: 'Ana Test', exact: true })).toHaveCount(1)
    await expect(main.getByRole('checkbox', { name: 'Ana Test', exact: true })).not.toBeChecked()
    await expect(main.getByRole('checkbox', { name: 'Iva Test (zamena)', exact: true })).toBeChecked()
    await main.getByRole('button', { name: 'Nazad na termine' }).click()
    await openTime(main, '20:00').click()
    await expect(main.getByRole('checkbox', { name: 'Ana Test', exact: true })).toHaveCount(1)
    await expect(main.getByRole('checkbox', { name: 'Iva Test (zamena)', exact: true })).toBeChecked()
    expect(calls.filter(call => call.name === 'ensure_session')).toHaveLength(1)
  })
})

test('restores a cancelled training only after confirmation and keeps completed attendance', async ({ page, calls }) => {
  await login(page)
  const main = page.getByRole('main')
  await openTime(main, '18:00').click()
  const presence = main.getByRole('checkbox', { name: 'Ana Test' })
  await presence.check()
  await main.getByRole('button', { name: 'Završi prozivku' }).click()
  await page.getByRole('dialog', { name: 'Završi prozivku?' }).getByRole('button', { name: 'Završi prozivku' }).click()
  await expect(main.getByRole('status').filter({ hasText: 'Prozivka je završena.' })).toBeVisible()
  await main.getByRole('button', { name: 'Otkaži trening' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Otkaži', exact: true }).click()
  await expect(presence).toBeDisabled()
  const dialog = page.getByRole('dialog', { name: 'Vrati otkazani trening?' })
  await main.getByRole('button', { name: 'Vrati trening' }).click()
  await dialog.getByRole('button', { name: 'Nazad' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(presence).toBeDisabled()
  expect(calls.filter(call => call.name === 'restore_session')).toHaveLength(0)
  await main.getByRole('button', { name: 'Vrati trening' }).click()
  await dialog.getByRole('button', { name: 'Vrati trening' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(presence).toBeChecked()
  await expect(presence).toBeEnabled()
  await expect(main.getByRole('status').filter({ hasText: 'Prozivka je završena.' })).toBeVisible()
  expect(calls.filter(call => call.name === 'restore_session')).toEqual([
    { name: 'restore_session', args: { p_session_id: sessionId(fixtureIds.started, today), p_cancelled_at: '2026-07-06T16:30:00Z' } },
  ])
})

test('daily print follows the opened training date in the weekly view', async ({ page, calls }) => {
  await login(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Termini', exact: true }).click()
  await page.getByRole('button', { name: 'Svi dani', exact: true }).click()
  const report = page.locator('.attendance-print')
  const date = report.locator('header time')
  await expect(date).toHaveAttribute('datetime', today)

  await openTime(page.getByRole('main'), '16:00').click()
  await expect(page.locator('main time[datetime="2026-07-07"]')).toBeVisible()
  await expect(date).toHaveAttribute('datetime', '2026-07-07')
  await expect(report.locator('section h2')).toHaveText(['Pioniri · 16:00–21:00'])
  expect(calls.filter(call => call.name === 'ensure_session')).toHaveLength(0)

  await page.getByRole('button', { name: 'Nazad na termine' }).click()
  await expect(date).toHaveAttribute('datetime', today)
  await expect(report.locator('section h2')).toHaveText([
    'Pioniri · 17:00–21:00', 'Pioniri · 18:00–21:00', 'Pioniri · 20:00–21:00',
  ])
})

test('daily print keeps the registration number captured with attendance', async ({ page, calls }) => {
  await login(page)
  const navigation = page.getByRole('navigation')
  await openTime(page.getByRole('main'), '18:00').click()
  await expect(page.getByRole('checkbox', { name: 'Ana Test' })).toBeVisible()
  await navigation.getByRole('button', { name: 'Podešavanja', exact: true }).click()
  await page.getByRole('button', { name: 'Uredi člana Ana Test' }).click()
  await expect(page.getByLabel('Registarski broj', { exact: true })).toHaveValue('0007/A')
  await page.getByLabel('Registarski broj', { exact: true }).fill('0010/A')
  await page.getByLabel('Pol', { exact: true }).selectOption('F')
  await page.getByRole('button', { name: 'Sačuvaj', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Uredi člana Ana Test' })).toBeVisible()
  expect(calls.find(call => call.name === 'save_child')?.args.p_child).toMatchObject({ registration_number: '0010/A' })
  await navigation.getByRole('button', { name: 'Termini', exact: true }).click()
  const printTable = page.locator('.attendance-print table')
  await expect(printTable.locator('th')).toHaveText(['No', 'Registarski broj', 'Ime i prezime', 'Prisustvo', 'Napomena'])
  await expect(printTable.locator('tbody td')).toHaveText(['1', '0007/A', 'Ana Test', 'Nije potvrđeno', '—'])
})

test('deletes the weekly schedule only after confirmation and retains attendance in daily print', async ({ page, calls }) => {
  await login(page)
  const main = page.getByRole('main')
  const navigation = page.getByRole('navigation')
  await openTime(main, '18:00').click()
  const presence = main.getByRole('checkbox', { name: 'Ana Test' })
  await presence.check()
  await expect(presence).toBeChecked()
  await navigation.getByRole('button', { name: 'Podešavanja', exact: true }).click()
  await page.getByRole('button', { name: 'Raspored termina', exact: true }).click()
  const edit = page.getByRole('button', { name: 'Uredi termin Ponedeljak 18:00' })
  await edit.click()
  await expect(main.getByText('Postojeći upis završite', { exact: false })).toHaveCount(0)
  const deleteButton = main.getByRole('button', { name: 'Obriši termin', exact: true })
  await deleteButton.click()
  const dialog = page.getByRole('dialog', { name: 'Obriši nedeljni termin?' })
  await dialog.getByRole('button', { name: 'Odustani' }).click()
  await expect(deleteButton).toBeVisible()
  expect(calls.filter(call => call.name === 'delete_term')).toHaveLength(0)
  await deleteButton.click()
  await dialog.getByRole('button', { name: 'Obriši termin' }).click()
  await expect(edit).toHaveCount(0)
  expect(calls.filter(call => call.name === 'delete_term')).toEqual([
    { name: 'delete_term', args: { p_term_id: fixtureIds.started } },
  ])
  await navigation.getByRole('button', { name: 'Termini', exact: true }).click()
  await expect(page.locator('.attendance-print tbody td')).toHaveText(['1', '0007/A', 'Ana Test', 'Prisutan', '—'])
  await openTime(main, '18:00').click()
  await expect(presence).toBeChecked()
  await main.getByRole('button', { name: 'Nazad na termine' }).click()
  await page.getByLabel('Datum', { exact: true }).filter({ visible: true }).fill('2026-07-13')
  await expect(openTime(main, '18:00')).toHaveCount(0)
})

test('deletes a group with its schedule while historical attendance and member profiles remain', async ({ page, calls }) => {
  await login(page)
  const main = page.getByRole('main')
  const navigation = page.getByRole('navigation')
  await openTime(main, '18:00').click()
  await main.getByRole('checkbox', { name: 'Ana Test' }).check()
  await navigation.getByRole('button', { name: 'Podešavanja', exact: true }).click()
  await page.getByRole('button', { name: 'Grupe', exact: true }).click()
  const edit = page.getByRole('button', { name: 'Uredi grupu Pioniri' })
  await edit.click()
  const remove = main.getByRole('button', { name: 'Obriši grupu', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Obriši grupu „Pioniri“?' })
  await remove.click()
  await expect(dialog).toContainText('Članovi koji će biti uklonjeni iz grupe: 1')
  await expect(dialog).toContainText('Nedeljni termini koji će biti obrisani iz rasporeda: 4')
  await dialog.getByRole('button', { name: 'Odustani' }).click()
  await expect(remove).toBeVisible()
  expect(calls.filter(call => call.name === 'delete_group')).toHaveLength(0)
  await remove.click()
  await dialog.getByRole('button', { name: 'Obriši', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Uredi grupu Druga grupa' })).toBeVisible()
  expect(calls.filter(call => call.name === 'delete_group')).toEqual([
    { name: 'delete_group', args: { p_group_id: fixtureIds.group } },
  ])
  await page.getByRole('button', { name: 'Članovi', exact: true }).click()
  await page.getByRole('button', { name: 'Uredi člana Ana Test' }).click()
  await expect(page.getByLabel('Glavna grupa', { exact: true })).toHaveValue('')
  await navigation.getByRole('button', { name: 'Termini', exact: true }).click()
  await expect(page.locator('.attendance-print tbody td')).toHaveText(['1', '0007/A', 'Ana Test', 'Prisutan', '—'])
  await expect(openTime(main, '20:00')).toHaveCount(0)
})

test('deletes a profile on confirmation and reconnects attendance on re-enrollment by registration number', async ({ page, calls }) => {
  await login(page)
  const main = page.getByRole('main')
  await openTime(main, '18:00').click()
  await main.getByRole('checkbox', { name: 'Ana Test' }).check()
  await page.getByRole('navigation').getByRole('button', { name: 'Podešavanja', exact: true }).click()
  const edit = page.getByRole('button', { name: 'Uredi člana Ana Test' })
  await edit.click()
  const remove = main.getByRole('button', { name: 'Obriši člana', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Obriši člana?' })
  await remove.click()
  await dialog.getByRole('button', { name: 'Odustani' }).click()
  await expect(remove).toBeVisible()
  expect(calls.filter(call => call.name === 'delete_member')).toHaveLength(0)
  await remove.click()
  await dialog.getByRole('button', { name: 'Obriši člana', exact: true }).click()
  await expect(edit).toHaveCount(0)
  await page.getByRole('button', { name: 'Dodaj člana' }).click()
  await page.getByLabel('Ime člana', { exact: true }).fill('Ana')
  await page.getByLabel('Prezime člana', { exact: true }).fill('Povratak')
  await page.getByLabel('Registarski broj').fill('0007/A')
  await page.getByLabel('Datum rođenja').fill('2015-01-01')
  await page.getByLabel('Pol', { exact: true }).selectOption('F')
  await page.getByLabel('Tip člana').selectOption('recreational')
  await page.getByLabel('Glavna grupa').selectOption(fixtureIds.group)
  await page.getByRole('button', { name: 'Poveži postojeći kontakt' }).click()
  await page.getByLabel('Kontakt 1', { exact: true }).selectOption(fixtureIds.parent)
  await page.getByLabel('Odnos kontakta 1 sa članom').fill('majka')
  await page.getByRole('button', { name: 'Sačuvaj', exact: true }).click()
  await page.getByRole('button', { name: 'Uredi člana Ana Povratak' }).click()
  await page.getByRole('button', { name: 'Istorija člana' }).click()
  await expect(page.getByRole('dialog', { name: 'Istorija člana' }).getByText('Ana Test · Prisutan')).toBeVisible()
  expect(calls.find(call => call.name === 'save_child')?.args.p_child).not.toMatchObject({ id: fixtureIds.ana })
})

test.describe('recovering presence when the post-save read fails', () => {
  test.use({ failRefreshAfterPresence: true })

  test('confirms the saved value after reloading without sending a duplicate write', async ({ page, calls }) => {
    await login(page)
    const main = page.getByRole('main')
    await openTime(main, '18:00').click()
    const presence = main.getByRole('checkbox', { name: 'Ana Test' })
    await presence.check()
    await expect(main.getByText(/Izmene su sačuvane, ali osvežavanje nije uspelo/)).toBeVisible()
    await main.getByRole('button', { name: 'Ponovo učitaj podatke' }).click()
    await expect(presence).toBeEnabled()
    await expect(presence).toBeChecked()
    await expect(main.getByText(/Izmena prisustva još nije potvrđena/)).toHaveCount(0)
    expect(calls.filter(call => call.name === 'set_presence')).toHaveLength(1)
  })
})
