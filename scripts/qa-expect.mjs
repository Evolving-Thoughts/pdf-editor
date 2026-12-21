/** The specs a run must report: every spec of the folder (or those whose file name holds a `--smokes` word), less those
 *  this kind of run leaves out on purpose. */
export function expectedSpecs(files, { only = null, leftOut = [] } = {}) {
  return files.filter(name => name.endsWith('.spec.mjs'))
    .filter(name => !leftOut.some(word => name === `${word}.spec.mjs`))
    .filter(name => !only || only.some(word => name.includes(word)))
}
/** Expected specs without a test that ran (passed or failed): a renamed spec, a project that matched nothing, a `test.only`
 *  elsewhere or a skip all count as missing, so the run fails instead of passing on less. */
export function missingSpecs(expected, tests) {
  const ran = new Set(tests.filter(test => test.status === 'PASS' || test.status === 'FAIL').map(test => test.file))
  return expected.filter(name => !ran.has(name))
}
/** Playwright reads its file arguments as regular expressions: the exact file, nothing else. */
export const fileFilter = name => `e2e[\\\\/]${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`
