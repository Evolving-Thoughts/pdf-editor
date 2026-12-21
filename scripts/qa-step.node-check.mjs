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
test('QA_WORKERS overrides the core count; otherwise one smoke per four cores, three to six', async () => {
  const { workerCount } = await import('../e2e/workers.mjs')
  assert.equal(workerCount({}, 4), 3)
  assert.equal(workerCount({}, 24), 6)
  assert.equal(workerCount({}, 16), 4)
  assert.equal(workerCount({}, 64), 6)
  assert.equal(workerCount({}, 2), 2)
  assert.equal(workerCount({}, 1), 1)
  assert.equal(workerCount({ QA_WORKERS: '2' }, 24), 2)
})

test('a spec that reports no test that ran makes the QA run fail', async () => {
  const { expectedSpecs, missingSpecs } = await import('./qa-expect.mjs')
  const expected = expectedSpecs(['a.spec.mjs', 'b.spec.mjs', 'real.spec.mjs', 'helper.mjs'], { leftOut: ['real'] })
  assert.deepEqual(expected, ['a.spec.mjs', 'b.spec.mjs'])
  assert.deepEqual(missingSpecs(expected, [{ file: 'a.spec.mjs', status: 'PASS' }]), ['b.spec.mjs'])
  assert.deepEqual(missingSpecs(expected, [{ file: 'a.spec.mjs', status: 'FAIL' }, { file: 'b.spec.mjs', status: 'NOT_RUN' }]), ['b.spec.mjs'])
  assert.deepEqual(missingSpecs(expected, [{ file: 'a.spec.mjs', status: 'PASS' }, { file: 'b.spec.mjs', status: 'PASS' }]), [])
  assert.deepEqual(expectedSpecs(['redaction.spec.mjs', 'export.spec.mjs'], { only: ['redact'] }), ['redaction.spec.mjs'])
})

test('a --smokes word selects exactly the files the check expects', async () => {
  const { fileFilter } = await import('./qa-expect.mjs')
  const pattern = new RegExp(fileFilter('a4.spec.mjs'))
  assert.ok(pattern.test('C:\\repo\\e2e\\a4.spec.mjs'))
  assert.ok(pattern.test('/repo/e2e/a4.spec.mjs'))
  assert.ok(!pattern.test('/repo/e2e/xa4.spec.mjs'))
  assert.ok(!pattern.test('/repo/e2e/a4xspec.mjs'))
})

test('the parts of a sharded run pass together only if every spec ran in one of them', async () => {
  const { mergeParts } = await import('./qa-merge.mjs')
  const files = ['a.spec.mjs', 'b.spec.mjs', 'mvp-real.spec.mjs', 'pages-deployment.spec.mjs']
  const one = { results: [{ name: 'test', status: 'PASS' }, { name: 'lint', status: 'PASS' }, { name: 'x', file: 'a.spec.mjs', status: 'PASS' }] }
  const two = { results: [{ name: 'test', status: 'NOT_RUN' }, { name: 'y', file: 'b.spec.mjs', status: 'PASS' }] }
  assert.deepEqual(mergeParts([one, two], files), [])
  assert.deepEqual(mergeParts([one], files), ['b.spec.mjs: no test of this spec ran in any part'])
  assert.deepEqual(mergeParts([two], files), ['test did not run in any part', 'lint did not run in any part', 'a.spec.mjs: no test of this spec ran in any part'])
  const failed = { results: [{ name: 'y', file: 'b.spec.mjs', status: 'FAIL', error: 'boom' }] }
  assert.deepEqual(mergeParts([one, failed], files), ['y: boom'])
})
