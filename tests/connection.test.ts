import assert from 'node:assert/strict'
import test from 'node:test'
import { connectionStatus, reportFirebaseConnection } from '../src/useOnline.ts'
import { requestTimeout } from '../src/requestTimeout.ts'

test('a live LAN alone cannot confirm a Firebase connection', () => {
  reportFirebaseConnection('checking')
  assert.equal(connectionStatus(true), 'checking')
  reportFirebaseConnection('offline')
  assert.equal(connectionStatus(true), 'offline')
  reportFirebaseConnection('online')
  assert.equal(connectionStatus(true), 'online')
  assert.equal(connectionStatus(false), 'offline')
})

test('an unreachable Firebase request times out even when the browser remains online', async () => {
  await assert.rejects(requestTimeout(new Promise(() => {}), 10), /timed out/)
  assert.equal(await requestTimeout(Promise.resolve('server response'), 100), 'server response')
  await assert.rejects(requestTimeout(Promise.reject(new Error('permission denied')), 100), /permission denied/)
})
