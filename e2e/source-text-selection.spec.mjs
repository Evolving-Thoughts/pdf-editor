// Direct native mouse selection must bind to proved source characters, not search text.
import { chooseTool, collectErrors, discardSourceDraft, openFoil, pageRail, pageReady, pdfInput, sourceAlert, sourceDraftItems, sourcePageStart, tabBar, topBar, sourcePageButton, steadyBox, transitionsDone, zoomButton } from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { caret, checked, checkInPdf, finishSource, inlineInput } from './source-inline-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('source-text-selection', async ({ launchBrowser, baseURL }) => {
const artifacts=process.env.SMOKE_ARTIFACT_DIR??'/tmp/pdf-editor-direct-selection'
mkdirSync(artifacts,{recursive:true})
const doc=await PDFDocument.create(),font=await doc.embedFont(StandardFonts.Helvetica)
const p=doc.addPage([600,800])
p.drawText('Hallo Welt Grüße München.',{font,size:12,x:60,y:700})
p.drawText('Following paragraph remains fixed.',{font,size:12,x:60,y:640})
// Native CropBox origin is not (0,0); overlay must use PDF.js source transform.
p.setCropBox(20,30,550,750)
const second=doc.addPage([600,800])
second.drawText('Safe fragment for correction.',{font,size:12,x:60,y:700})
// This non-identity text matrix is displayed, but not editable by the adapter.
second.drawText('Skewed unproved text.',{font,size:12,x:60,y:600,xSkew:{type:'degrees',angle:10}})
const input=Buffer.from(await doc.save())
const browser=await launchBrowser()
const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true})
const errors=[];collectErrors(page, errors)
const editor=()=>page.locator('.source-inline')
const marked=async()=>{const [x,y]=await caret(page);return (await inlineInput(page).inputValue()).slice(x,y)}
const ready=()=>page.locator('.source-page-stage:not(.source-page-loading) .source-selection-layer[data-analysis-state="ready"]').waitFor()
async function drag(run,from,to){
 await transitionsDone(page);await steadyBox(run)
 const a=await run.locator('span').nth(from).boundingBox(),b=await run.locator('span').nth(to-1).boundingBox()
 assert.ok(a&&b)
 await page.mouse.move(a.x+.05,a.y+a.height*.55);await page.mouse.down();await page.mouse.move(b.x+b.width-.05,b.y+b.height*.55,{steps:15});await page.mouse.up()
}
try{
 await page.goto(baseURL??'http://127.0.0.1:5237')
 await pdfInput(page).setInputFiles({name:'direct-selection.pdf',mimeType:'application/pdf',buffer:input})
 await pageReady(page)
 await chooseTool(page, 'Text ändern');await ready();await sourcePageStart(page)
 assert.equal(await editor().count(),0,'no automatic first run selection')
 // T22.3: open changes are listed on the foil (group „Offen“), not in a second list.
 await openFoil(page)
 assert.equal(await page.locator('.source-pages, .source-drafts').count(),0,'no own page list or draft list')
 const run=page.locator('.source-run-hit').filter({hasText:'Hallo Welt Grüße München.'})
 await drag(run,6,10);await editor().waitFor()
 assert.equal(await marked(),'Welt','native mouse drag selects only the marked word in the inline editor')
 assert.equal(await inlineInput(page).evaluate(el=>el===document.activeElement),true,'inline input receives focus')
 assert.equal(await page.locator('.source-inline-selection').count(),1,'selected source word remains highlighted')
 await page.screenshot({path:artifacts+'/selection-desktop.png',fullPage:true})
 await page.keyboard.insertText('Erde')
 const next=page.locator('.source-run-hit').filter({hasText:'Following paragraph'})
 // Opening another paragraph leaves the first one: it is checked and taken over, without a prompt.
 // The foil follows the panel a render later: wait for the count instead of reading it once.
 const draftsAre=async(n,message)=>{for(let i=0;i<40&&await sourceDraftItems(page).count()!==n;i++)await page.waitForTimeout(50);assert.equal(await sourceDraftItems(page).count(),n,message)}
 const undo=()=>page.getByRole('button',{name:'Rückgängig',exact:true}).click(),redo=()=>page.getByRole('button',{name:'Wiederholen',exact:true}).click()
 await next.click()
 await checked(page);await editor().waitFor()
 assert.equal(await inlineInput(page).inputValue(),'Following paragraph remains fixed.','another paragraph opens without a discard prompt')
 await draftsAre(0,'the first paragraph is in the PDF, not an open change')
 await page.locator('.source-run-hit').filter({hasText:'Hallo Erde Grüße München.'}).waitFor()
 await inlineInput(page).focus();await page.keyboard.press('End');await page.keyboard.insertText(' Now')
 await draftsAre(1,'second paragraph draft')
 // Toolbar undo/redo steps through the typing first, then through the document history.
 await undo();await draftsAre(0);assert.equal(await inlineInput(page).inputValue(),'Following paragraph remains fixed.','undo restores the second paragraph')
 await undo();await page.locator('.source-run-hit').filter({hasText:'Hallo Welt Grüße München.'}).waitFor()
 await editor().waitFor()
 await redo();await draftsAre(1,'redo restores the typing')
 await inlineInput(page).focus()
 await page.keyboard.press('Control+z');await draftsAre(0,'Ctrl+Z inside the paragraph uses the same history')
 await page.keyboard.press('Control+y');await draftsAre(1,'Ctrl+Y redoes it')
 await discardSourceDraft(page).click();await draftsAre(0)
 await undo();await draftsAre(1,'discarding is undoable');await discardSourceDraft(page).click()
 await drag(run,6,10);await page.keyboard.insertText('Erde')
 await checkInPdf(page)
 const changed=page.locator('.source-run-hit').filter({hasText:'Hallo Erde Grüße München.'})
 await zoomButton(page,'in').click();await ready()
 await changed.click();await editor().waitFor()
 assert.equal(await inlineInput(page).inputValue(),'Hallo Erde Grüße München.','a checked paragraph opens again')
 await drag(next,0,9);await editor().waitFor()
 assert.equal(await marked(),'Following','zoom and cropped-origin mapping remain accurate')
 await sourcePageButton(page, 2).click();await ready()
 assert.equal(await editor().count(),0,'page change resets selection')
 const unproved=page.getByRole('button',{name:/Unterstützung nicht nachgewiesen: Skewed/})
 await unproved.click()
 assert.match(await sourceAlert(page).innerText(),/nicht als sicher markierbarer/)
 assert.equal(await editor().count(),0,'unproved text never authorizes an edit')
 await page.setViewportSize({width:390,height:844})
 await tabBar(page).locator('button').first().waitFor();await page.waitForFunction(()=>document.querySelector('.source-page-stage')?.getBoundingClientRect().width<390)
 const safe=page.locator('.source-run-hit').filter({hasText:'Safe fragment'})
 await safe.scrollIntoViewIfNeeded();await safe.focus();await page.keyboard.press('Enter');await editor().waitFor()
 assert.equal(await inlineInput(page).inputValue(),'Safe fragment for correction.','keyboard selection works on mobile layout')
 assert.deepEqual(await caret(page),[29,29],'keyboard opens with the caret at the end')
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'no mobile viewport overflow')
 await page.screenshot({path:artifacts+'/selection-mobile.png',fullPage:true})
 // A page switch leaves the paragraph: its change is checked and taken over too.
 await page.keyboard.insertText(' Now')
 await page.setViewportSize({width:1440,height:1000});await pageRail(page).waitFor();await sourcePageButton(page, 1).click()
 await checked(page);await openFoil(page)
 await draftsAre(0,'the page 2 change is in the PDF')
 assert.equal(await topBar(page).getByRole('button',{name:'Text ändern',exact:true}).getAttribute('aria-pressed'),'true','the pressed bar button leads back to the normal view')
 await finishSource(page)
 const pending=page.waitForEvent('download');await page.getByRole('button',{name:'Exportieren',exact:true}).click();await confirmDefaultExport(page)
 const dl=await pending,task=getDocument({data:Uint8Array.from(readFileSync(await dl.path())),standardFontDataUrl:resolve('node_modules/pdfjs-dist/standard_fonts')+'/'})
 try{const pdf=await task.promise,items=(await(await pdf.getPage(1)).getTextContent()).items.filter(i=>'str'in i);assert.equal(items.map(i=>i.str).filter(Boolean).join(' '),'Hallo Erde Grüße München. Following paragraph remains fixed.');assert.equal(items.at(-1).transform[5],640);const second=(await(await pdf.getPage(2)).getTextContent()).items.filter(i=>'str'in i).map(i=>i.str).join('');assert.match(second,/Safe fragment for correction\. ?Now/,'the page 2 correction is applied in the same step')}finally{await task.destroy()}
 assert.deepEqual(errors,[])
 console.log('PASS direct selection: native drag into inline editor, cropped origin, partial replacement export, focus, persistent highlight, checked on leaving (other paragraph, page switch), draft and document undo, unsupported text, zoom, keyboard/mobile, changes on two pages')
}catch(e){console.error((await page.locator('body').innerText()).slice(-2200));await page.screenshot({path:artifacts+'/failure.png',fullPage:true});throw e}finally{await browser.close()}
})
