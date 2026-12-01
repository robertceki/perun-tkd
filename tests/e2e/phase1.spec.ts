import { test, expect, login, fixtureIds } from './fixtures'

test('settings keeps core forms and reuses the existing sibling contact', async ({ page, calls }) => {
  await login(page)
  await page.getByRole('button', { name: 'Podešavanja', exact: true }).click()
  const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' })
  const label = (name: string | RegExp) => page.getByLabel(name, { exact: typeof name === 'string' })
  await button('Roditelji/staratelji').click()
  await button(/Uredi kontakt Mira Test/i).click()
  await label('Telefon').fill('000123')
  await button('Sačuvaj').click()
  await button(/Uredi kontakt Mira Test/i).click()
  await expect(label('Telefon')).toHaveValue('000123')
  await button('Otkaži').click()

  await button('Grupe').click()
  await button(/Dodaj grupu/i).click()
  await label(/^Naziv(?: grupe)?$/).fill('Nova grupa')
  await button('Sačuvaj').click()
  await expect(page.getByRole('heading', { name: 'Nova grupa' })).toBeVisible()

  await button('Članovi').click()
  await button(/Dodaj člana/i).click()
  await label('Ime člana').fill('Lana')
  await label('Prezime člana').fill('Test')
  await label('Registarski broj').fill('  0009/L  ')
  await label('Datum rođenja').fill('2016-01-01')
  await label('Pol').selectOption('F')
  await label('Tip člana').selectOption('recreational')
  await label('Glavna grupa').selectOption({ label: 'Nova grupa' })
  if (!await label('Kontakt 1').isVisible()) await button(/Poveži postojeći kontakt/i).click()
  await label('Kontakt 1').selectOption(fixtureIds.parent)
  await label(/Odnos kontakta 1/).fill('majka')
  await button('Sačuvaj').click()
  await expect(button('Uredi člana Lana Test')).toBeVisible()
  expect(calls.find(call => call.name === 'save_child')?.args.p_child).toMatchObject({ registration_number: '0009/L' })
  expect(calls.find(call => call.name === 'save_child')?.args.p_contacts).toEqual([
    expect.objectContaining({ contact_id: fixtureIds.parent, is_primary: true }),
  ])

  await button('Raspored termina').click()
  await expect(button(/Dodaj termin/i)).toBeVisible()
  await expect(page.getByText(/odgovorni trener|created_by|updated_by/i)).toHaveCount(0)
})

test('child notes preserve multiple lines after reload and can be cleared', async ({ page, calls }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const label = (name: string) => page.getByLabel(name, { exact: true })
  const openChildren = async () => {
    await button('Podešavanja').click()
    await button('Članovi').click()
  }
  const edit = button('Uredi člana Lana Test')
  const notes = label('Napomene')
  const multiline = 'Poneti opremu.\nKontaktirati roditelja posle treninga.'
  const save = async () => {
    await button('Sačuvaj').click()
    await expect(notes).toBeHidden()
  }

  await login(page)
  await openChildren()
  await button('Dodaj člana').click()
  await label('Ime člana').fill('Lana')
  await label('Prezime člana').fill('Test')
  await label('Registarski broj').fill('  0009/L  ')
  await label('Datum rođenja').fill('2016-01-01')
  await label('Pol').selectOption('F')
  await label('Tip člana').selectOption('recreational')
  await label('Glavna grupa').selectOption(fixtureIds.group)
  await button('Poveži postojeći kontakt').click()
  await label('Kontakt 1').selectOption(fixtureIds.parent)
  await label('Odnos kontakta 1 sa članom').fill('majka')
  await expect(notes).toHaveValue('')
  await save()

  await edit.click()
  await expect(notes).toHaveValue('')
  await notes.fill(multiline)
  await save()
  await page.reload()
  await openChildren()
  await edit.click()
  await expect(notes).toHaveValue(multiline)

  await notes.fill('')
  await save()
  await page.reload()
  await openChildren()
  await edit.click()
  await expect(notes).toHaveValue('')
  expect(calls.filter(call => call.name === 'save_child').map(call => call.args.p_child))
    .toEqual([null, multiline, null].map(value => expect.objectContaining({ notes: value })))
})

test('mocked login survives a browser reload', async ({ page, calls }) => {
  await login(page)
  await page.reload()
  await expect(page.getByRole('button', { name: 'Odjavi se' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: /glavna navigacija/i })).toBeVisible()
  expect(calls.filter(call => call.name === 'ensure_session')).toEqual([])
})


test('an existing enrollment blocks a duplicate for the same period', async ({ page, calls }) => {
  await login(page)
  await page.getByRole('button', { name: 'Podešavanja', exact: true }).click()
  await page.getByRole('button', { name: 'Raspored termina', exact: true }).click()
  await page.getByRole('button', { name: 'Uredi termin Ponedeljak 18:00' }).click()
  await page.getByRole('button', { name: 'Dodaj upis' }).click()

  const child = page.getByLabel('Član za upis 2', { exact: true })
  await expect(child.getByRole('option', { name: 'Ana Test — već prijavljeno' })).toBeDisabled()
  await expect(child.getByRole('option', { name: 'Iva Test' })).toBeEnabled()
  await page.getByLabel('Upis 1 do (prazno: bez završetka)', { exact: true }).fill('2099-01-01')
  const start = page.getByLabel('Upis 2 od', { exact: true })
  await start.fill('2099-01-01')
  await expect(child.getByRole('option', { name: 'Ana Test — već prijavljeno' })).toBeDisabled()
  await start.fill('2099-01-02')
  await child.selectOption(fixtureIds.ana)
  await start.fill('2098-12-31')
  await expect(page.getByRole('alert').filter({ hasText: 'Član je već prijavljen' })).toBeVisible()
  await page.getByRole('button', { name: 'Sačuvaj', exact: true }).click()
  expect(calls.filter(call => call.name === 'save_term')).toHaveLength(0)

  await start.fill('2099-01-02')
  await page.getByRole('button', { name: 'Sačuvaj', exact: true }).click()
  await expect.poll(() => calls.filter(call => call.name === 'save_term')).toHaveLength(1)
  expect(calls.find(call => call.name === 'save_term')?.args.p_assignments).toEqual(expect.arrayContaining([
    expect.objectContaining({ child_id: fixtureIds.ana, valid_to: '2099-01-01' }),
    expect.objectContaining({ child_id: fixtureIds.ana, valid_from: '2099-01-02' }),
  ]))
})

test('medical exam date rejects future input, persists, filters, and clears', async ({ page, calls }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const openChildren = async () => {
    await button('Podešavanja').click()
    await button('Članovi').click()
  }
  const date = page.getByLabel('Datum lekarskog pregleda', { exact: true })
  const edit = button('Uredi člana Ana Test')
  const clear = button('Obriši datum lekarskog pregleda')
  const save = button('Sačuvaj')
  const filter = page.getByLabel('Lekarski pregled', { exact: true })
  const writes = () => calls.filter(call => call.name === 'save_child').map(call => call.args.p_child)

  await login(page)
  await openChildren()
  await edit.click()
  await expect(date).toHaveValue('')
  await expect(date).toHaveAttribute('max', '2026-07-06')
  await date.fill('2026-07-07')
  await save.click()
  await expect(date).toBeVisible()
  expect(await date.evaluate((input: HTMLInputElement) => input.validity.rangeOverflow)).toBe(true)
  expect(writes()).toEqual([])

  await date.fill('2026-01-20')
  const sex = page.getByLabel('Pol', { exact: true })
  await expect(sex).toHaveAttribute('required', '')
  await save.click()
  expect(writes()).toEqual([])
  await sex.selectOption('F')
  await save.click()
  await expect(date).toBeHidden()
  await page.reload()
  await openChildren()
  await expect(button('Uredi člana Iva Test')).toBeVisible()
  await page.getByRole('button', { name: 'Filteri', exact: true }).click()
  await filter.selectOption({ label: 'Ističe uskoro ili je istekao' })
  await expect(page.getByRole('button', { name: 'Filteri (1)', exact: true })).toBeVisible()
  await button('Prikaži rezultate').click()
  await expect(filter).toBeHidden()
  await expect(edit).toBeVisible()
  await expect(page.getByText('Lekarski pregled ističe za 14 dana', { exact: true })).toBeVisible()
  await expect(button('Uredi člana Iva Test')).toHaveCount(0)

  await edit.click()
  await expect(date).toHaveValue('2026-01-20')
  await clear.click()
  await expect(date).toHaveValue('')
  await save.click()
  await expect(edit).toHaveCount(0)
  await expect(page.getByRole('status').filter({ hasText: 'Nema članova koji odgovaraju izabranim filterima.' })).toBeVisible()
  await page.reload()
  await openChildren()
  await edit.click()
  await expect(date).toHaveValue('')
  expect(writes()).toEqual(['2026-01-20', null].map(value => expect.objectContaining({
    id: fixtureIds.ana, medical_exam_date: value,
  })))
})

for (const [examDate, warning] of [
  ['2026-01-05', 'Lekarski pregled je istekao 05.07.2026.'],
  ['2026-01-21', 'Lekarski pregled važi do 21.07.2026.'],
] as const) {
  test.describe(`children with an exam on ${examDate}`, () => {
    test.use({ anaMedicalExamDate: examDate })

    test('shows the exact expiry date', async ({ page, calls }) => {
      await login(page)
      await page.getByRole('button', { name: 'Podešavanja', exact: true }).click()
      await page.getByRole('button', { name: 'Članovi', exact: true }).click()
      await page.getByRole('button', { name: 'Uredi člana Ana Test' }).click()
      await expect(page.getByText(warning, { exact: true })).toBeVisible()
      expect(calls.filter(call => call.name === 'save_child')).toEqual([])
    })
  })
}

test('competitor details persist and the membership filter excludes recreational children', async ({ page, calls }) => {
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const label = (name: string) => page.getByLabel(name, { exact: true })
  const openChildren = async () => {
    await button('Podešavanja').click()
    await button('Članovi').click()
  }
  const weight = label('Težinska kategorija (opciono)')
  const competitionClass = label('Takmičarska klasa (opciono)')
  await login(page)
  await openChildren()
  await button('Uredi člana Ana Test').click()
  await label('Tip člana').selectOption('competitor')
  await expect(competitionClass).toHaveValue('')
  await expect(weight).toHaveValue('')
  await label('Pol').selectOption('F')
  await expect(weight.getByRole('option').allTextContents()).resolves.toEqual(['Bez težinske kategorije', '-27 kg'])
  await label('Datum rođenja').fill('2014-12-31')
  await expect(weight.getByRole('option', { name: '-29 kg' })).toBeAttached()
  await label('Pol').selectOption('M')
  await expect(weight.getByRole('option', { name: '-29 kg' })).toHaveCount(0)
  await weight.selectOption('cadets:M:-33')
  await competitionClass.selectOption('B')
  await button('Sačuvaj').click()
  await expect(weight).toBeHidden()
  expect(calls.find(call => call.name === 'save_child')?.args.p_child).toMatchObject({
    id: fixtureIds.ana, member_type: 'competitor', sex: 'M', competition_class: 'B', weight_category_id: 'cadets:M:-33',
  })
  await page.reload()
  await openChildren()
  await page.getByRole('button', { name: 'Filteri', exact: true }).click()
  await label('Tip člana').selectOption('competitor')
  await expect(page.getByRole('row', { name: /Iva Test/ })).toHaveCount(0)
  await button('Uredi člana Ana Test').click()
  await expect(label('Tip člana')).toHaveValue('competitor')
  await expect(competitionClass).toHaveValue('B')
  await expect(weight).toHaveValue('cadets:M:-33')
})

test('removes a member from the group only after confirmation and retains the profile', async ({ page, calls }) => {
  await login(page)
  const navigation = page.getByRole('navigation')
  await navigation.getByRole('button', { name: 'Podešavanja', exact: true }).click()
  await page.getByRole('button', { name: 'Grupe', exact: true }).click()
  await page.getByRole('button', { name: 'Uredi grupu Pioniri' }).click()
  const remove = page.getByRole('button', { name: 'Ukloni člana Ana Test iz grupe' })
  const dialog = page.getByRole('dialog', { name: 'Ukloni člana iz grupe?' })
  await remove.click()
  await dialog.getByRole('button', { name: 'Odustani' }).click()
  await expect(remove).toBeVisible()
  expect(calls.filter(call => call.name === 'remove_group_member')).toHaveLength(0)
  await remove.click()
  await dialog.getByRole('button', { name: 'Ukloni iz grupe' }).click()
  await expect(remove).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ukloni člana Iva Test iz grupe' })).toBeVisible()
  expect(calls.filter(call => call.name === 'remove_group_member')).toEqual([
    { name: 'remove_group_member', args: { p_group_id: fixtureIds.group, p_child_id: fixtureIds.ana } },
  ])
  await page.getByRole('button', { name: 'Članovi', exact: true }).click()
  await page.getByRole('button', { name: 'Uredi člana Ana Test' }).click()
  await expect(page.getByLabel('Glavna grupa', { exact: true })).toHaveValue('')
  await expect(page.getByLabel('Status člana', { exact: true })).toHaveValue('active')
})

test.describe('monthly membership fees', () => {
  test.use({ initialTime: '2026-07-20T12:00:00Z' })

  test('prepares an unpaid warning, pauses it, and records three months in one payment', async ({ page, calls }) => {
    await login(page)
    await page.getByRole('button', { name: 'Podešavanja', exact: true }).click()
    await page.getByRole('button', { name: 'Članarine', exact: true }).click()
    await page.getByLabel('Član', { exact: true }).selectOption(fixtureIds.ana)
    const message = page.getByRole('textbox', { name: 'Pripremljena poruka' })
    await expect(message).toHaveValue(/neće moći da prisustvuje treninzima/)
    await page.getByLabel('Pauziraj obaveštenja do').fill('2026-07-25')
    await page.getByRole('button', { name: 'Sačuvaj pauzu' }).click()
    await expect(page.getByText('Obaveštenja su pauzirana do 2026-07-25.')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Ana Test', exact: true })).toHaveCount(0)
    await expect(message).toHaveCount(0)
    await page.getByLabel('Od meseca').fill('2026-05')
    for (const name of [/maj/i, /jun/i, /jul/i]) await page.getByRole('checkbox', { name }).check()
    await page.getByRole('button', { name: 'Evidentiraj uplatu' }).click()
    await expect(page.getByText(/Plaćeno 2026-07-20/)).toHaveCount(3)
    expect(calls.filter(call => call.name === 'save_membership_fees')).toEqual([
      { name: 'save_membership_fees', args: { p_child_id: fixtureIds.ana, p_months: ['2026-05-01','2026-06-01','2026-07-01'], p_paid_on: '2026-07-20' } },
    ])
    await page.getByRole('checkbox', { name: /maj/i }).check()
    await page.getByRole('button', { name: 'Poništi evidentiranu uplatu' }).click()
    await expect(page.getByText(/Plaćeno 2026-07-20/)).toHaveCount(2)
  })
})

test.describe('membership reminder on the fifteenth', () => {
  test.use({ initialTime: '2026-07-15T12:00:00Z' })

  test('prepares the reminder without the later warning', async ({ page, calls }) => {
    await login(page)
    await page.getByRole('button', { name: 'Podešavanja', exact: true }).click()
    await page.getByRole('button', { name: 'Članarine', exact: true }).click()
    await page.getByRole('button', { name: 'Ana Test', exact: true }).click()
    await expect(page.getByText('Podsetnik od 15. u mesecu')).toBeVisible()
    await expect(page.getByRole('textbox', { name: 'Pripremljena poruka' })).toHaveValue(/proverite uplatu/)
    expect(calls.filter(call => call.name !== 'get_server_time')).toEqual([])
  })
})

test('finds a member by registration number and confirms an overlapping weekly term', async ({ page, calls }) => {
  await login(page)
  await page.getByRole('button', { name: 'Podešavanja', exact: true }).click()
  await page.getByLabel('Pretraži članove').fill('0007/A')
  await expect(page.getByRole('button', { name: 'Uredi člana Ana Test' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Uredi člana Iva Test' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Raspored termina', exact: true }).click()
  await page.getByRole('button', { name: 'Dodaj termin' }).click()
  await page.getByLabel('Grupa termina', { exact: true }).selectOption(fixtureIds.group)
  await page.getByLabel('Početak', { exact: true }).fill('18:30')
  await page.getByLabel('Završetak', { exact: true }).fill('19:30')
  await page.getByRole('button', { name: 'Sačuvaj', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Termini se preklapaju' })
  await expect(dialog).toContainText('18:00–21:00')
  await dialog.getByRole('button', { name: 'Nazad' }).click()
  expect(calls.filter(call => call.name === 'save_term')).toHaveLength(0)
  await page.getByRole('button', { name: 'Sačuvaj', exact: true }).click()
  await dialog.getByRole('button', { name: 'Sačuvaj termin' }).click()
  await expect(page.getByRole('button', { name: 'Uredi termin Ponedeljak 18:30' })).toBeVisible()
  expect(calls.filter(call => call.name === 'save_term')).toHaveLength(1)
})
