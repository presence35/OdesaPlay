// The admin route is one comparison and one exit. The comparison is the only thing that can be
// wrong quietly, so it is tested on its own rather than through the server.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { tokenMatches } from '../admin-routes.js'

test('the exact token matches', () => {
  assert.equal(tokenMatches('a'.repeat(64), 'a'.repeat(64)), true)
})

test('a wrong token of the same length does not match', () => {
  assert.equal(tokenMatches('b'.repeat(64), 'a'.repeat(64)), false)
})

test('a token of another length does not match and does not throw', () => {
  assert.equal(tokenMatches('a', 'a'.repeat(64)), false)
  assert.equal(tokenMatches('a'.repeat(65), 'a'.repeat(64)), false)
})

test('an unconfigured token matches nothing, including an empty header', () => {
  assert.equal(tokenMatches('', ''), false)
  assert.equal(tokenMatches('anything', ''), false)
})

test('a missing header does not match', () => {
  assert.equal(tokenMatches(undefined, 'a'.repeat(64)), false)
  assert.equal(tokenMatches(null, 'a'.repeat(64)), false)
})
