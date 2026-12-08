import type { Dict } from '../dict'
import { bar, fileMenu, moreGroups, shapeTools, tools } from './bar'
import { core } from './core'
import { confirm } from './dialogs'
import { common, drafts, language, meta, start } from './shell'

export const en: Dict = {
  meta, language, common, start, drafts,
  tools, shapeTools, moreGroups, bar, fileMenu,
  confirm,
  core,
}
