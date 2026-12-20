import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runQaStep } from './qa-step.mjs'

async function check(args, verify, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'qa-step-test-')),
    output = []
  try {
    const result = await runQaStep({
      name: 'fixture',
      command: process.execPath,
      args,
      root,
      print: (line) => output.push(line),
      ...options,
    })
    verify(
      result,
      output.join('\n'),
      readFileSync(join(root, 'fixture.log'), 'utf8'),
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}
test('a failed assertion remains failed and its final stack is visible in CI', async () => {
  await check(
    [
      '-e',
      "console.log('SETUP OK'); console.error('AssertionError: active match covered by search panel'); process.exitCode = 3",
    ],
    (result, visible, full) => {
      assert.equal(result.status, 'FAIL')
      assert.equal(result.code, 3)
      assert.match(
        visible,
        /AssertionError: active match covered by search panel/,
      )
      assert.match(full, /AssertionError/)
    },
  )
})
test('failure output is bounded but its full log is retained', async () => {
  await check(
    ['-e', "for(let i=0;i<100;i++)console.log('LINE_'+i);process.exitCode=1"],
    (result, visible, full) => {
      assert.equal(result.status, 'FAIL')
      assert.doesNotMatch(visible, /LINE_0\n/)
      assert.match(visible, /LINE_99/)
      assert.match(full, /LINE_0\n/)
    },
  )
})
test('a failure reason printed early stays visible after long output', async () => {
  await check(
    ['-e', "console.error('FAIL lato-regular: editor/export x differs: 36 vs 39');for(let i=0;i<100;i++)console.log('LINE_'+i);process.exitCode=1"],
    (result, visible) => {
      assert.equal(result.status, 'FAIL')
      assert.match(visible, /FAIL lato-regular: editor\/export x differs: 36 vs 39/)
      assert.doesNotMatch(visible, /LINE_0\n/)
    },
  )
})
test('passing output is not echoed as a failure', async () => {
  await check(
    ['-e', "console.log('PASS fixture')"],
    (result, visible, full) => {
      assert.equal(result.status, 'PASS')
      assert.doesNotMatch(visible, /last 60/)
      assert.match(full, /PASS fixture/)
    },
  )
})
test('a timed-out step is explicitly identified and remains failed', async () => {
  await check(
    ['-e', 'setInterval(()=>{},1000)'],
    (result, visible) => {
      assert.equal(result.status, 'FAIL')
      assert.equal(result.timedOut, true)
      assert.match(visible, /TIMEOUT/)
    },
    { timeoutMs: 150 },
  )
})
test('the pool runs no more than its size at once and keeps every result in job order', async () => {
  const { runInPool } = await import('./qa-pool.mjs')
  let running = 0,
    peak = 0
  const job = (value, ms) => async () => {
    running += 1
    peak = Math.max(peak, running)
    await new Promise((resolve) => setTimeout(resolve, ms))
    running -= 1
    return value
  }
  const results = await runInPool([job('a', 30), job('b', 5), job('c', 5), job('d', 1)], 2)
  assert.equal(peak, 2)
  assert.deepEqual(results, ['a', 'b', 'c', 'd'])
})
test('a failed step in the pool stays failed while the others still run', async () => {
  const { runInPool } = await import('./qa-pool.mjs')
  const root = mkdtempSync(join(tmpdir(), 'qa-pool-test-'))
  try {
    const step = (name, code) => () => runQaStep({ name, command: process.execPath, args: ['-e', `process.exitCode=${code}`], root, print: () => {} })
    const results = await runInPool([step('red', 1), step('green', 0)], 2)
    assert.deepEqual(results.map((x) => x.status), ['FAIL', 'PASS'])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('longest steps start first, unknown ones keep their order; QA_WORKERS overrides the core count', async () => {
  const { longestFirst, workerCount } = await import('./qa-pool.mjs')
  assert.deepEqual(longestFirst(['x', 'slow', 'y', 'mid'], { slow: 90, mid: 20 }), ['slow', 'mid', 'x', 'y'])
  assert.equal(workerCount({}, 4), 3)
  assert.equal(workerCount({}, 24), 6)
  assert.equal(workerCount({}, 16), 4)
  assert.equal(workerCount({}, 64), 6)
  assert.equal(workerCount({}, 2), 2)
  assert.equal(workerCount({}, 1), 1)
  assert.equal(workerCount({ QA_WORKERS: '2' }, 24), 2)
})
