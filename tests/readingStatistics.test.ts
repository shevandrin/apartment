import assert from 'node:assert/strict'
import test from 'node:test'
import { Timestamp } from 'firebase/firestore'
import { parseDate, type Reading } from '../src/readingModel.ts'
import { readingStatistics } from '../src/statisticsModel.ts'

function reading(id: string, date: string, value: number, overrides: Partial<Reading> = {}): Reading {
  return {
    id, meterId: 'meter', readingDate: parseDate(date), value,
    unit: 'm³', kind: 'regular', createdBy: 'member', updatedBy: 'member',
    createdAt: Timestamp.fromMillis(1), updatedAt: Timestamp.fromMillis(1),
    ...overrides,
  }
}

test('no estimates with fewer than two readings', () => {
  assert.deepEqual(readingStatistics([]), { intervals: [], months: [] })
  assert.equal(readingStatistics([reading('a', '2026-01-01', 10)]).months.length, 0)
})

test('cross-month intervals allocate consumption proportionally without extrapolation', () => {
  const result = readingStatistics([
    reading('b', '2026-02-10', 160), reading('a', '2026-01-20', 100),
  ])
  assert.equal(result.intervals[0].value, 60)
  assert.deepEqual(result.months.map(row => [row.month, row.coveredDays, row.calendarDays]), [
    ['2026-01', 12, 31], ['2026-02', 9, 28],
  ])
  assert.ok(Math.abs(result.months[0].value! - 60 * 12 / 21) < 1e-10)
  assert.ok(Math.abs(result.months.reduce((sum, row) => sum + row.value!, 0) - 60) < 1e-10)
})

test('leap-year February and year transitions use calendar days', () => {
  const leap = readingStatistics([reading('a', '2028-02-01', 0), reading('b', '2028-03-01', 29)])
  assert.deepEqual(leap.months.map(row => [row.month, row.value, row.coveredDays]), [['2028-02', 29, 29]])
  const year = readingStatistics([reading('a', '2026-12-31', 0), reading('b', '2027-01-02', 10)])
  assert.deepEqual(year.months.map(row => [row.month, row.value]), [['2026-12', 5], ['2027-01', 5]])
})

test('resets, replacements and unmarked decreases leave gaps, not zero-consumption days', () => {
  for (const kind of ['reset', 'replacement', 'regular'] as const) {
    const result = readingStatistics([
      reading('a', '2026-01-01', 100), reading('b', '2026-01-10', 5, { kind }),
      reading('c', '2026-01-15', 15),
    ])
    assert.equal(result.intervals[0].value, null)
    assert.equal(result.months[0].value, 10)
    assert.equal(result.months[0].coveredDays, 5)
  }
  const unknown = readingStatistics([
    reading('a', '2026-01-01', 100), reading('b', '2026-02-01', 5, { kind: 'reset' }),
  ])
  assert.equal(unknown.months[0].value, null)
  assert.equal(unknown.months[0].coveredDays, 0)
})

test('same-day changes are excluded from monthly allocation and explicitly counted', () => {
  const result = readingStatistics([
    reading('a', '2026-01-01', 100), reading('b', '2026-01-01', 105),
    reading('c', '2026-02-01', 115),
  ])
  assert.equal(result.intervals[0].value, 5)
  assert.equal(result.months[0].value, 10)
  assert.equal(result.months[0].omittedChanges, 1)
  assert.equal(result.months[0].coveredDays, 31)
})

test('units remain separate and intervals crossing unit changes are excluded', () => {
  const result = readingStatistics([
    reading('a', '2026-01-01', 10), reading('b', '2026-01-05', 14),
    reading('c', '2026-01-10', 100, { unit: 'kWh' }),
    reading('d', '2026-01-15', 110, { unit: 'kWh' }),
  ])
  assert.equal(result.intervals[1].value, null)
  assert.deepEqual(result.months.map(row => [row.unit, row.value, row.coveredDays]), [
    ['kWh', 10, 5], ['m³', 4, 4],
  ])
})

test('a covered zero-consumption interval is distinct from an unknown interval', () => {
  const result = readingStatistics([reading('a', '2026-01-01', 0), reading('b', '2026-02-01', 0)])
  assert.equal(result.months[0].value, 0)
  assert.equal(result.months[0].coveredDays, 31)
})
