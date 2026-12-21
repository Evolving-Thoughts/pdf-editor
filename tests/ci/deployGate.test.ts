import { readdirSync, readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const workflow = (name: string) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const job = (text: string, name: string) => text.slice(text.indexOf(`\n  ${name}:`) + 1).split(/\n {2}(?=[a-z-]+:\n)/)[0]

test('the website is published only after the build and the full QA passed', () => {
  const deploy = workflow('deploy-pages.yml'), qa = workflow('mvp-qa.yml')
  expect(job(deploy, 'qa')).toMatch(/uses: \.\/\.github\/workflows\/mvp-qa\.yml/)
  expect(job(deploy, 'deploy')).toMatch(/needs: \[build, qa\]/)
  expect(job(deploy, 'deploy')).toMatch(/if: github\.event_name != 'pull_request'/)
  // The QA runs through the deploy workflow only: its own triggers would run it twice and leave the deploy unguarded by it.
  expect(qa).toMatch(/\non:\n {2}workflow_call:/)
  expect(qa).not.toMatch(/\n {2}(pull_request|push):/)
  expect(qa).toMatch(/npm run qa:ci/)
})

test('a step that pipes a check into tee fails when the check fails', () => {
  for (const name of ['mvp-qa.yml', 'deploy-pages.yml']) {
    const steps = workflow(name).split(/\n {6}- /).slice(1)
    for (const step of steps.filter(step => /\|\s*tee\b/.test(step))) expect(step, step.split('\n')[0]).toMatch(/\n {8}shell: bash\n/)
  }
})

test('the QA check passes only after both parts of the smokes passed and every spec ran in one of them', () => {
  const qa = workflow('mvp-qa.yml'), check = job(qa, 'mvp-qa')
  expect(job(qa, 'smokes')).toMatch(/npm run qa:ci -- --shard \$\{\{ matrix\.shard \}\}\/2/)
  expect(job(qa, 'smokes')).toMatch(/shard: \[1, 2\]/)
  expect(check).toMatch(/needs: \[smokes\]/)
  expect(check).toMatch(/if: needs\.smokes\.result != 'success'\n {8}run: exit 1/)
  expect(check).toMatch(/node scripts\/qa-merge\.mjs qa-parts\/qa-part-1 qa-parts\/qa-part-2/)
  expect(check).toMatch(/verify-protected-export\.py/)
  expect(check).toMatch(/verify-table-export\.py/)
})

test('the job that runs the smokes installs the command-line tools the specs call', () => {
  const smokes = job(workflow('mvp-qa.yml'), 'smokes')
  const specs = readdirSync(new URL('../../e2e/', import.meta.url)).filter(name => name.endsWith('.mjs'))
  const calls = (tool: string) => specs.some(name => readFileSync(new URL(`../../e2e/${name}`, import.meta.url), 'utf8').includes(`'${tool}'`))
  for (const [tool, pkg] of [['pdftotext', 'poppler-utils'], ['qpdf', 'qpdf']])
    if (calls(tool)) expect(smokes, `${tool} needs ${pkg}`).toMatch(new RegExp(`apt-get install -y[^\\n]*\\b${pkg}\\b`))
})
