import assert from 'node:assert/strict'
import test from 'node:test'
import { Timestamp } from 'firebase/firestore'
import { backupJson, importPlan, parseBackup, readingsCsv, type Backup } from '../src/backupModel.ts'
import { parseDate } from '../src/readingModel.ts'

function backup(): Backup {
  return {
    format: 'apartment-backup', version: 1, exportedAt: '2026-12-25T12:00:00.000Z',
    household: { id: 'apartment', name: 'Our apartment', createdAt: Timestamp.fromMillis(0) },
    meters: [{ id: 'meter-a', name: 'Küche, "kalt"', type: 'coldWater', unit: 'm³', location: 'Küche', active: true }],
    readings: [{
      id: 'reading-a', meterId: 'meter-a', readingDate: parseDate('2026-12-01'),
      value: 100.25, unit: 'm³', kind: 'regular', createdBy: 'member-a', updatedBy: 'member-b',
      createdAt: new Timestamp(100, 123456789), updatedAt: new Timestamp(200, 987654321),
    }],
  }
}

test('JSON backup round trip preserves Unicode, attribution and timestamp nanoseconds', () => {
  const original = backup()
  const restored = parseBackup(backupJson(original))
  assert.equal(backupJson(restored), backupJson(original))
  assert.equal(restored.readings[0].createdAt.nanoseconds, 123456789)
  assert.equal(restored.meters[0].location, 'Küche')
  assert.equal(restored.readings[0].updatedBy, 'member-b')
})

test('imported source attribution also survives subsequent export and import', () => {
  const original = backup()
  original.readings[0].source = {
    createdBy: 'original-user', updatedBy: 'original-editor',
    createdAt: new Timestamp(0, 1), updatedAt: new Timestamp(0, 2),
  }
  assert.equal(backupJson(parseBackup(backupJson(original))), backupJson(original))
})

test('unknown versions, household IDs and extra permission fields are rejected', () => {
  const data = JSON.parse(backupJson(backup()))
  for (const value of [
    { ...data, version: 2 },
    { ...data, household: { ...data.household, id: 'other' } },
    { ...data, members: ['outsider'] },
    { ...data, meters: [{ ...data.meters[0], role: 'admin' }] },
  ]) assert.throws(() => parseBackup(JSON.stringify(value)))
})

test('duplicate IDs, invalid document paths and dangling reading references are rejected', () => {
  const data = JSON.parse(backupJson(backup()))
  for (const value of [
    { ...data, meters: [data.meters[0], data.meters[0]] },
    { ...data, readings: [data.readings[0], data.readings[0]] },
    { ...data, meters: [{ ...data.meters[0], id: '../meter' }] },
    { ...data, readings: [{ ...data.readings[0], meterId: 'missing' }] },
  ]) assert.throws(() => parseBackup(JSON.stringify(value)))
})

test('invalid meter units, reading values and dates are rejected before writes', () => {
  const data = JSON.parse(backupJson(backup()))
  for (const value of [
    { ...data, meters: [{ ...data.meters[0], unit: 'm3' }] },
    { ...data, readings: [{ ...data.readings[0], value: -1 }] },
    { ...data, readings: [{ ...data.readings[0], value: '100' }] },
    { ...data, readings: [{ ...data.readings[0], readingDate: { seconds: 1, nanoseconds: 0 } }] },
    { ...data, readings: [{ ...data.readings[0], createdAt: { seconds: 1, nanoseconds: 1e9 } }] },
  ]) assert.throws(() => parseBackup(JSON.stringify(value)))
})

test('legacy optional location is normalized and unknown source fields are rejected', () => {
  const data = JSON.parse(backupJson(backup()))
  delete data.meters[0].location
  assert.equal(parseBackup(JSON.stringify(data)).meters[0].location, '')
  data.readings[0].source = { createdBy: 'someone', createdAt: {}, updatedBy: 'someone', updatedAt: {}, role: 'admin' }
  assert.throws(() => parseBackup(JSON.stringify(data)))
})

test('import preview identifies new records, matching records and conflicts', () => {
  const original = backup()
  const empty = importPlan(original, [], [])
  assert.equal(empty.missingMeters.length, 1)
  assert.equal(empty.missingReadings.length, 1)
  assert.equal(importPlan(original, original.meters, original.readings).skipped, 2)
  const conflict = importPlan(original,
    [{ ...original.meters[0], location: 'Changed' }],
    [{ ...original.readings[0], value: 200 }],
  )
  assert.deepEqual(conflict.conflicts, ['Meter meter-a', 'Reading reading-a'])
})

test('a resumed import skips committed data even when importer attribution differs', () => {
  const original = backup()
  const imported = {
    ...original.readings[0], createdBy: 'importer', updatedBy: 'importer',
    createdAt: Timestamp.now(), updatedAt: Timestamp.now(),
  }
  const plan = importPlan(original, original.meters, [imported])
  assert.equal(plan.skipped, 2)
  assert.equal(plan.conflicts.length, 0)
  assert.equal(plan.missingReadings.length, 0)
})

test('CSV preserves quoting and Unicode and neutralizes spreadsheet formulas', () => {
  const original = backup()
  const csv = readingsCsv(original)
  assert.ok(csv.startsWith('\uFEFF'))
  assert.ok(csv.includes('"Küche, ""kalt"""'))
  assert.ok(csv.includes('"m³"'))
  assert.ok(csv.includes('"2026-12-01"'))
  for (const name of ['=1+1', ' +SUM(A1)', '-1+2', '@SUM(A1)', '\tformula']) {
    original.meters[0].name = name
    assert.ok(readingsCsv(original).includes('"' + "'" + name + '"'))
  }
})
