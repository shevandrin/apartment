import assert from 'node:assert/strict'
import { afterEach, beforeEach, test } from 'node:test'
import {
  enableOfflineCache, forgetHouseholdAccess, lastVerifiedAccess,
  offlineCacheEnabled, rememberHouseholdAccess,
} from '../src/offlineAccess.ts'

const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
let values: Map<string, string>

beforeEach(() => {
  values = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  })
})

afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'localStorage', original)
  else Reflect.deleteProperty(globalThis, 'localStorage')
})

test('offline storage is opt-in and does not remember access while disabled', () => {
  assert.equal(offlineCacheEnabled(), false)
  rememberHouseholdAccess('project', 'member')
  assert.equal(values.size, 0)
  assert.equal(lastVerifiedAccess('project', 'member'), null)
})

test('a verification receipt cannot be reused for another account or project', () => {
  enableOfflineCache()
  rememberHouseholdAccess('project', 'member')
  assert.ok(lastVerifiedAccess('project', 'member'))
  assert.equal(lastVerifiedAccess('project', 'outsider'), null)
  assert.equal(lastVerifiedAccess('other-project', 'member'), null)
})

test('sign-out or a server denial removes the account verification receipt', () => {
  enableOfflineCache()
  rememberHouseholdAccess('project', 'member')
  forgetHouseholdAccess('project', 'member')
  assert.equal(lastVerifiedAccess('project', 'member'), null)
})

test('blocked browser storage cannot create an offline verification grant', () => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    get() { throw new Error('Storage blocked') },
  })
  assert.equal(offlineCacheEnabled(), false)
  assert.equal(lastVerifiedAccess('project', 'member'), null)
  assert.doesNotThrow(() => rememberHouseholdAccess('project', 'member'))
  assert.doesNotThrow(() => forgetHouseholdAccess('project', 'member'))
  assert.throws(() => enableOfflineCache())
})
