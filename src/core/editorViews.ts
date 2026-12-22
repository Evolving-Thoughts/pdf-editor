// Which main view is open and where the document view continues (framework-free, ADR-004).
// Every way between the views passes through here, so they all treat the page the same.

export type MainView = 'document' | 'pages' | 'sourceText' | 'table'
type DocumentDialog = 'info' | 'labels' | 'watermark' | 'ocr' | 'sensitive'
/** Where the viewed page's top edge stood on screen (px from the window top) in the view that was left (T26.9). `from`: where
 *  it is seen now, when that differs (T28.2: back from „Text ändern“ it rides from there to `top`, where it stood before). */
export type PageTop = { kind: 'page-start' } | { kind: 'at'; top: number; from?: number }
export const PAGE_START: PageTop = { kind: 'page-start' }

export class EditorViews {
  main: MainView = 'document'
  dialog: DocumentDialog | null = null
  searchOpen = false
  /** Page shown when the document view was left, then the page shown in the other view:
   * those views open there, and the document view returns to it. Never a reason to re-render. */
  viewedPage = 0
  /** The document view still has to scroll there. */
  returnPage: number | null = null
  /** Where the next view puts that page, so a switch between the document and Text ändern does not move it. */
  handedTop: PageTop = PAGE_START
  private listeners = new Set<() => void>()
  private version = 0

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getVersion = (): number => this.version

  private changed() {
    this.version += 1
    this.listeners.forEach(listener => listener())
  }

  private go(main: MainView, visiblePage: number, top?: number, from?: number) {
    if (this.main === 'document' && main !== 'document') this.viewedPage = visiblePage
    if (this.main !== 'document' && main === 'document') this.returnPage = this.viewedPage
    if (this.main !== main) this.handedTop = top === undefined ? PAGE_START : from === undefined ? { kind: 'at', top } : { kind: 'at', top, from }
    this.main = main
  }

  private show(main: MainView, visiblePage: number, top?: number) {
    this.go(main, visiblePage, top)
    this.dialog = null
    this.searchOpen = false
    this.changed()
  }

  togglePages(visiblePage: number) { this.show(this.main === 'pages' ? 'document' : 'pages', visiblePage) }
  /** `top`: where the visible page's top edge stands on screen. */
  toggleSourceText(visiblePage: number, top?: number) { this.show(this.main === 'sourceText' ? 'document' : 'sourceText', visiblePage, top) }
  openTable(visiblePage: number) { this.show('table', visiblePage) }

  /** The table or text correction asks to be closed; `top`: where its page's top edge goes on screen, `from`: where it is
   *  seen now, if elsewhere. */
  closeMain(top?: number, from?: number) {
    this.go('document', this.viewedPage, top, from)
    this.changed()
  }

  /** Document info opens over any view. The others work on the document view. */
  openDialog(dialog: DocumentDialog, visiblePage: number) {
    if (dialog !== 'info') {
      if (this.main === 'document') this.viewedPage = visiblePage
      this.go('document', visiblePage)
    }
    this.dialog = dialog
    this.changed()
  }

  closeDialog() {
    this.dialog = null
    this.changed()
  }

  private showSearch(open: boolean, visiblePage: number) {
    this.go('document', visiblePage)
    this.dialog = null
    this.searchOpen = open
    this.changed()
  }

  toggleSearch(visiblePage: number) { this.showSearch(!this.searchOpen, visiblePage) }
  openSearch(visiblePage: number) { this.showSearch(true, visiblePage) }

  closeSearch() {
    this.searchOpen = false
    this.changed()
  }

  /** A jump to a place in the document: that place wins over the remembered page. */
  showDocument() {
    this.main = 'document'
    this.returnPage = null
    this.handedTop = PAGE_START
    this.changed()
  }

  rememberPage(index: number) {
    this.viewedPage = index
  }

  /** The document view has reached the page. */
  returned() {
    this.returnPage = null
    this.handedTop = PAGE_START
  }

  /** Shown again after a display error: the document at the page last seen, with nothing open over it. */
  restart() {
    this.main = 'document'
    this.dialog = null
    this.searchOpen = false
    this.returnPage = this.viewedPage
    this.handedTop = PAGE_START
    this.changed()
  }

  /** Another document was opened. */
  reset() {
    this.main = 'document'
    this.dialog = null
    this.searchOpen = false
    this.viewedPage = 0
    this.returnPage = null
    this.handedTop = PAGE_START
    this.changed()
  }
}
