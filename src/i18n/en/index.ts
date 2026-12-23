import type { Dict } from '../dict'
import { bar, fileMenu, moreGroups, shapeTools, tools } from './bar'
import { core } from './core'
import { confirm } from './dialogs'
import { sourceText } from './sourceText'
import { exporting } from './exporting'
import { pages } from './pages'
import { objects } from './objects'
import { app } from './app'
import { common, crash, drafts, language, meta, start } from './shell'
import { vault } from './vault'
import { appUpdate } from './appUpdate'
import { details } from './details'

export const en: Dict = {
  meta, language, common, start, drafts, crash,
  tools, shapeTools, moreGroups, bar, fileMenu,
  confirm,
  sourceText, exporting, pages, objects, app,
  core, vault, appUpdate, details,
}
