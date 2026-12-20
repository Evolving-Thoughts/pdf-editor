import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const workflow = (name: string) => readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8')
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
