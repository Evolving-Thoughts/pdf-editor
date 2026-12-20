import { readFileSync } from 'node:fs'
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
