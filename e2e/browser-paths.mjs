// Which Chromium and WebKit the smokes drive: CHROMIUM_PATH / WEBKIT_PATH, else Playwright's own builds.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { chromium, webkit } from 'playwright'

/** WEBKIT_PATH, else Playwright's own WebKit build; else the newest installed one of another Playwright release, which this
 *  Playwright still drives as long as it is the same WebKit version (checked in T36: 2359 and 2388 are WebKit 27.2 like 2370). */
export function webkitPath() {
  if (process.env.WEBKIT_PATH) {
    if (!existsSync(process.env.WEBKIT_PATH)) throw new Error(`WEBKIT_PATH does not exist: ${process.env.WEBKIT_PATH}`)
    return process.env.WEBKIT_PATH
  }
  if (existsSync(webkit.executablePath())) return webkit.executablePath()
  const home = join(webkit.executablePath(), '..', '..')
  const installed = existsSync(home) ? readdirSync(home).filter(name => /^webkit-\d+$/.test(name)).sort((a, b) => Number(b.slice(7)) - Number(a.slice(7))) : []
  for (const name of installed) {
    const path = join(home, name, process.platform === 'win32' ? 'Playwright.exe' : 'pw_run.sh')
    if (existsSync(path)) return path
  }
  throw new Error('WebKit missing. Run npx playwright install webkit or set WEBKIT_PATH.')
}

export function chromiumPath() {
  if (process.env.CHROMIUM_PATH) {
    if (!existsSync(process.env.CHROMIUM_PATH))
      throw new Error(
        `CHROMIUM_PATH does not exist: ${process.env.CHROMIUM_PATH}`,
      )
    return process.env.CHROMIUM_PATH
  }
  // Playwright's own Chromium does not start under Windows here (spawn UNKNOWN); Edge does.
  if (process.platform === 'win32') {
    const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
    if (existsSync(edge)) return edge
  }
  if (existsSync(chromium.executablePath())) return chromium.executablePath()
  for (const name of ['chromium', 'chromium-browser', 'google-chrome']) {
    try {
      const command = process.platform === 'win32' ? 'where' : 'which'
      const path = execFileSync(command, [name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      })
        .trim()
        .split(/\r?\n/)[0]
      if (existsSync(path)) return path
    } catch {
      /* Try the next installed browser. */
    }
  }
  throw new Error(
    'Chromium missing. Run npx playwright install chromium or set CHROMIUM_PATH.',
  )
}
