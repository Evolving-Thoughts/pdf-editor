// qa: dev-server (test hooks, /src modules or page.route)
import { chooseTool, collectErrors, confirmRedaction, openDrafts, pdfInput, pendingRedactions, redactAllHitsButton, redactHitButton, redactionFill, redactSelectionButton, returnToSelection, saveDraft, withSingleKeys } from './browser-helper.mjs'
import { confirmDefaultExport, confirmExportRisks, finishExport } from './export-smoke-helper.mjs'
import { DOWNLOAD, exportDialog, exportDone, exportName } from './browser-helper.mjs'
import { PDFDocument,PDFName,StandardFonts } from 'pdf-lib'
import { mkdirSync,readFileSync,mkdtempSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
// T26.4: this smoke keeps the image path; a white shading under each marked page sends it there (precise-redaction-smoke covers the precise path).
import { whiteShadingFirst } from '../scripts/fixtures/fallback-shading.mjs'
import { test } from './smoke-fixtures.mjs'

test('redaction', async ({ launchBrowser, baseURL }) => {
const out=process.env.SMOKE_ARTIFACT_DIR??mkdtempSync(join(tmpdir(),'pdf-redaction-'));mkdirSync(out,{recursive:true})
const browser=await launchBrowser()
const p=await browser.newPage({viewport:{width:1280,height:1100},acceptDownloads:true}),errors=[]
await withSingleKeys(p)
collectErrors(p, errors)
const btn=name=>p.getByRole('button',{name,exact:true})
async function drag(pageIndex,x1,y1,x2,y2){const el=p.locator('.pages .page').nth(pageIndex);await el.scrollIntoViewIfNeeded();const r=await el.boundingBox();await p.mouse.move(r.x+x1,r.y+y1);await p.mouse.down();await p.mouse.move(r.x+x2,r.y+y2,{steps:4});await p.mouse.up()}
async function exported(file){const event=p.waitForEvent('download');await btn('Exportieren').click(); await confirmDefaultExport(p);await (await event).saveAs(join(out,file));return new Uint8Array(readFileSync(join(out,file)))}
async function parsed(bytes){return p.evaluate(async data=>{const {getDocument,GlobalWorkerOptions,OPS}=await import('/node_modules/pdfjs-dist/build/pdf.mjs');GlobalWorkerOptions.workerSrc='/node_modules/pdfjs-dist/build/pdf.worker.min.mjs';const task=getDocument({data:new Uint8Array(data)}),doc=await task.promise,result=[];try{for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i),text=(await page.getTextContent()).items.map(t=>t.str??'').join(' '),ops=await page.getOperatorList(),annotations=await page.getAnnotations();const canvas=document.createElement('canvas'),v=page.getViewport({scale:1});canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);await page.render({canvas,viewport:v}).promise;const ctx=canvas.getContext('2d');result.push({text,fields:annotations.filter(a=>a.subtype==='Widget').map(a=>a.fieldName),vector:ops.fnArray.includes(OPS.showText),pixel:Array.from(ctx.getImageData(100,200,1,1).data)});canvas.width=1;canvas.height=1}return result}finally{await task.destroy()}},Array.from(bytes))}
try{
 const doc=await PDFDocument.create(),a=doc.addPage([600,800]),b=doc.addPage([600,800]),font=await doc.embedFont(StandardFonts.Helvetica);whiteShadingFirst(doc,a)
 a.drawText('SECRET-FIRST-ABCD',{x:40,y:600,size:20,font});b.drawText('PUBLIC-VECTOR-PAGE',{x:40,y:600,size:20,font})
 const field=doc.getForm().createTextField('Private');field.setText('SECRET-FIELD');field.addToPage(a,{x:40,y:520,width:250,height:26})
 const publicField=doc.getForm().createTextField('Public');publicField.setText('Keep editable');publicField.addToPage(b,{x:40,y:520,width:250,height:26})
 const bytes=await doc.save();await p.goto(baseURL??'http://localhost:5220')
 await pdfInput(p).setInputFiles({name:'redaction.pdf',mimeType:'application/pdf',buffer:Buffer.from(bytes)})
 await p.locator('.pages .page canvas').first().waitFor()
 await chooseTool(p, 'Ausfüllen');await drag(0,50,230,50,230);await p.locator('.textbox textarea').fill('SECRET-OVERLAY');await p.locator('.textbox textarea').press('Escape')
 await chooseTool(p, 'Schwärzen');await drag(0,30,160,390,310);await p.locator('.redaction-overlay.selected').waitFor();assert.equal(await btn('Exportieren').isDisabled(),true)
 // T21.3: locked, not silently disabled. Pressing it explains why, by mouse and keyboard, and opens nothing.
 const exportButton=btn('Exportieren');assert.equal(await exportButton.getAttribute('aria-disabled'),'true');assert.equal(await exportButton.getAttribute('disabled'),null)
 assert.match(await p.locator('.redaction-bar').textContent(),/Vor dem Export anwenden oder verwerfen\./)
 await exportButton.click({force:true});await p.locator('.lock-hint[data-visible]').filter({hasText:'Zum Exportieren zuerst die Schwärzung anwenden oder verwerfen.'}).waitFor();assert.equal(await p.getByRole('dialog').count(),0)
 // T22.2: the hint never covers the buttons that solve the lock, and any tap elsewhere closes it (touch keeps no focus to lose).
 {const hint=await p.locator('.lock-hint[data-visible]').boundingBox();for(const name of ['Vormerkungen verwerfen','Schwärzung anwenden …']){const b=await btn(name).boundingBox();assert.ok(hint.x>=b.x+b.width||b.x>=hint.x+hint.width||hint.y>=b.y+b.height||b.y>=hint.y+hint.height,`The lock hint leaves „${name}“ free`)}
  const rail=await p.locator('.workspace').boundingBox();await p.mouse.click(rail.x+8,rail.y+rail.height-8);await p.locator('.lock-hint[data-visible]').waitFor({state:'detached'});await exportButton.click({force:true});await p.locator('.lock-hint[data-visible]').waitFor()}
 await exportButton.evaluate(el=>el.blur());await p.locator('.lock-hint[data-visible]').waitFor({state:'detached'});await exportButton.focus();await p.keyboard.press('Enter');await p.locator('.lock-hint[data-visible]').waitFor();assert.equal(await p.getByRole('dialog').count(),0);await p.locator('.redaction-overlay.selected').waitFor()
 // A single key for a locked tool says why, like a click on its button (T21.9).
 await exportButton.evaluate(el=>el.blur());await p.locator('.lock-hint[data-visible]').waitFor({state:'detached'});await p.keyboard.press('e');await p.locator('.lock-hint[data-visible]').filter({hasText:'Zuerst die vorgemerkte Schwärzung anwenden oder verwerfen.'}).waitFor();assert.equal(await p.locator('.source-correction').count(),0);await p.keyboard.press('Escape');await p.locator('.redaction-overlay').first().click()
 const gripStyle=await p.locator('.redaction-grip').first().evaluate(el=>({target:el.getBoundingClientRect().width,visible:getComputedStyle(el,'::after').width}));assert.equal(gripStyle.visible,'8px');assert.ok(gripStyle.target>=44)
 // Every corner grip resizes freely; pending areas also move without dragging page content.
 for(const corner of ['nw','ne','sw','se']){const grip=p.locator(`.redaction-grip.${corner}`),r=await grip.boundingBox();await p.mouse.move(r.x+r.width/2,r.y+r.height/2);await p.mouse.down();await p.mouse.move(r.x+r.width/2+(corner.endsWith('w')?-4:4),r.y+r.height/2+(corner.startsWith('n')?-4:4));await p.mouse.up()}
 const savedStyle=await p.locator('.redaction-overlay').getAttribute('style');const cancelling=p.locator('.redaction-grip.se'),cr=await cancelling.boundingBox();await p.mouse.move(cr.x+cr.width/2,cr.y+cr.height/2);await p.mouse.down();await p.mouse.move(cr.x+cr.width/2+24,cr.y+cr.height/2+24);await cancelling.dispatchEvent('pointercancel',{pointerId:1});await p.mouse.up();assert.equal(await p.locator('.redaction-overlay').getAttribute('style'),savedStyle);
 let region=await p.locator('.redaction-overlay').boundingBox();assert.ok(region.width>360&&region.height>150)
 await p.mouse.move(region.x+region.width/2,region.y+region.height/2);await p.mouse.down();await p.mouse.move(region.x+region.width/2+2,region.y+region.height/2+2);await p.mouse.up()
 await p.screenshot({path:join(out,'desktop-pending.png')});await p.setViewportSize({width:390,height:900});const mobileWorkspace=await p.locator('.workspace').boundingBox();assert.ok(mobileWorkspace.height>=320);await p.locator('.pages').scrollIntoViewIfNeeded();await p.screenshot({path:join(out,'mobile-pending.png'),fullPage:true});await p.emulateMedia({colorScheme:'dark'});await p.screenshot({path:join(out,'mobile-pending-dark.png'),fullPage:true});await p.emulateMedia({colorScheme:'light'});await p.setViewportSize({width:1280,height:1100});
 await saveDraft(p);await p.waitForFunction(()=>document.querySelector('.draft-save-status')?.textContent.includes('Gespeichert ·'))
 await p.reload();await openDrafts(p);await p.locator('.draft-open').first().click();await p.locator('.redaction-overlay').waitFor();assert.equal(await btn('Exportieren').isDisabled(),true)
 await btn('Schwärzung anwenden …').click();await p.getByRole('dialog').waitFor();await btn('Abbrechen').click();assert.equal(await p.locator('.redaction-overlay').count(),1)
 await btn('Schwärzung anwenden …').click();await confirmRedaction(p);await p.waitForFunction(()=>!document.querySelector('.redaction-overlay')&&!document.querySelector('.pages')?.textContent.includes('aktualisiert'))
 await p.getByRole('textbox',{name:'Public',exact:true}).waitFor();assert.equal(await p.getByRole('textbox',{name:'Private',exact:true}).count(),0)
 const black=await exported('black.pdf'),read=await parsed(black)
 assert.equal(read[0].text,'');assert.deepEqual(read[0].fields,[]);assert.equal(read[0].vector,false);assert.deepEqual(read[0].pixel,[0,0,0,255]);assert.ok(read[1].text.includes('PUBLIC-VECTOR-PAGE'));assert.equal(read[1].vector,true);assert.deepEqual(read[1].fields,['Public'])
 assert.deepEqual((await PDFDocument.load(black)).getForm().getFields().map(f=>f.getName()),['Public'])
 await btn('Rückgängig').click();await p.locator('.redaction-overlay').waitFor();await p.getByRole('textbox',{name:'Private',exact:true}).waitFor();assert.equal(await p.locator('.textbox textarea').inputValue(),'SECRET-OVERLAY')
 await btn('Wiederholen').click();await btn('Exportieren').waitFor({state:'visible'});await p.getByRole('textbox',{name:'Public',exact:true}).waitFor()
 await saveDraft(p);await p.waitForFunction(()=>document.querySelector('.draft-save-status')?.textContent.includes('Gespeichert ·'));await p.reload();await openDrafts(p);await p.locator('.draft-open').first().click();await p.getByRole('textbox',{name:'Public',exact:true}).waitFor();assert.equal((await parsed(await exported('reopened.pdf')))[0].text,'')
 await p.screenshot({path:join(out,'desktop-black.png')})
 // White mask: uses the exact existing textbox implementation and PDF.js-derived starting size/baseline.
 await pdfInput(p).setInputFiles({name:'white.pdf',mimeType:'application/pdf',buffer:Buffer.from(bytes)})
 await p.getByRole('textbox',{name:'Private',exact:true}).waitFor();await chooseTool(p, 'Schwärzen');await redactionFill(p).selectOption('white');await drag(0,30,160,390,310)
 await btn('Schwärzung anwenden …').click();await confirmRedaction(p);await p.locator('.textbox textarea').waitFor();await p.locator('.textbox textarea').fill('REPLACEMENT-VISIBLE');await p.locator('.textbox textarea').press('Escape')
 const white=await parsed(await exported('white.pdf'));assert.ok(white[0].text.includes('REPLACEMENT-VISIBLE'));assert.ok(!white[0].text.includes('SECRET'));assert.deepEqual(white[0].pixel,[255,255,255,255]);assert.ok(white[1].text.includes('PUBLIC-VECTOR-PAGE'))
 await p.screenshot({path:join(out,'desktop-white.png')});await p.setViewportSize({width:390,height:900});await p.screenshot({path:join(out,'mobile-white.png'),fullPage:true})
 // T22.2: text from a selection and from search becomes pending areas, one undoable step per action; textbox hits are left out honestly.
 await p.setViewportSize({width:1280,height:1100});await p.getByRole('navigation',{name:'Seiten',exact:true}).waitFor()
 const words=await PDFDocument.create(),helv=await words.embedFont(StandardFonts.Helvetica),secret='GEHEIMNAME',prefix='Kunde: '
 const w1=words.addPage([600,800]),w2=words.addPage([600,800]),w3=words.addPage([600,800]);whiteShadingFirst(words,w1);whiteShadingFirst(words,w2)
 w1.drawText(prefix+secret,{x:40,y:600,size:20,font:helv});w2.drawText('Erneut '+secret+' hier',{x:40,y:600,size:20,font:helv});w3.drawText('NUR-OEFFENTLICH',{x:40,y:600,size:20,font:helv})
 await pdfInput(p).setInputFiles({name:'search.pdf',mimeType:'application/pdf',buffer:Buffer.from(await words.save())});await p.locator('.bar-file').filter({hasText:'search.pdf'}).waitFor();await p.locator('.pages .page canvas[data-render-state="ready"]').first().waitFor()
 assert.equal(await p.locator('.redaction-notice').count(),0,'No warning strip over the page')
 await chooseTool(p,'Ausfüllen');await drag(2,50,360,50,360);await p.locator('.textbox textarea').fill(secret);await p.locator('.textbox textarea').press('Escape');await returnToSelection(p)
 await p.locator('.pages .page').first().scrollIntoViewIfNeeded();const line=p.locator('.pages .page').first().locator('.textLayer span[data-fragment]').first();await line.click({clickCount:3})
 await redactSelectionButton(p).click();await p.waitForFunction(()=>document.querySelectorAll('.redaction-overlay').length===1);assert.equal(await pendingRedactions(p),1)
 await btn('Rückgängig').click();await p.waitForFunction(()=>!document.querySelector('.redaction-overlay'));assert.equal(await pendingRedactions(p),0)
 await p.keyboard.press('Control+f');await p.getByRole('textbox',{name:'Suchtext',exact:true}).fill(secret.toLowerCase());await p.waitForFunction(()=>document.querySelector('.search-controls [role="status"]')?.textContent==='1 / 3')
 assert.equal(await redactAllHitsButton(p).textContent(),'Alle Treffer schwärzen (2)','The textbox hit is not counted');assert.match(await p.locator('.search-note').textContent(),/1 Treffer liegt in einem Textfeld und wird nicht geschwärzt/)
 await redactAllHitsButton(p).click();await p.waitForFunction(()=>document.querySelectorAll('.redaction-overlay').length===2);assert.equal(await pendingRedactions(p),2,'Two pending areas, nothing applied')
 assert.equal(await redactAllHitsButton(p).textContent(),'Alle Treffer schwärzen (0)');assert.equal(await redactHitButton(p).getAttribute('aria-disabled'),'true')
 await btn('Rückgängig').click();assert.equal(await pendingRedactions(p),0,'One undo step removes all marks of one action');await btn('Wiederholen').click();assert.equal(await pendingRedactions(p),2)
 await p.keyboard.press('Escape');await btn('Schwärzung anwenden …').click();await p.getByRole('dialog').waitFor()
 assert.equal(await p.evaluate(()=>document.activeElement?.textContent),'Abbrechen','Focus starts on „Abbrechen“');assert.ok(await btn('Jetzt endgültig schwärzen').isVisible());assert.match(await p.locator('.redaction-confirm .redaction-warning').textContent(),/Originaldatei und zuletzt bearbeitete PDFs/)
 await p.keyboard.press('Enter');await p.getByRole('dialog').waitFor({state:'detached'});assert.equal(await pendingRedactions(p),2,'Enter does not apply by accident')
 await btn('Schwärzung anwenden …').click();await confirmRedaction(p);await p.waitForFunction(()=>!document.querySelector('.redaction-overlay')&&!document.querySelector('.pages')?.textContent.includes('aktualisiert'))
 const searchEvent=p.waitForEvent('download');await btn('Exportieren').click();await p.locator('.export-confidential').filter({hasText:'Originaldatei und zuletzt bearbeitete PDFs'}).waitFor();await confirmDefaultExport(p);await (await searchEvent).saveAs(join(out,'search.pdf'))
 const searched=await parsed(new Uint8Array(readFileSync(join(out,'search.pdf'))))
 assert.ok(!searched[0].text.includes(secret)&&!searched[1].text.includes(secret),'The found word is no longer extractable');assert.ok(searched[2].text.includes('NUR-OEFFENTLICH')&&searched[2].vector,'An unmarked page keeps its text')
 const hitPixel=await p.evaluate(async({data,x,y})=>{const {getDocument,GlobalWorkerOptions}=await import('/node_modules/pdfjs-dist/build/pdf.mjs');GlobalWorkerOptions.workerSrc='/node_modules/pdfjs-dist/build/pdf.worker.min.mjs';const task=getDocument({data:new Uint8Array(data)}),doc=await task.promise;try{const page=await doc.getPage(1),v=page.getViewport({scale:1}),canvas=document.createElement('canvas');canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);await page.render({canvas,viewport:v}).promise;const c=canvas.getContext('2d');return [Array.from(c.getImageData(x,y,1,1).data),Array.from(c.getImageData(20,40,1,1).data)]}finally{await task.destroy()}},{data:Array.from(readFileSync(join(out,'search.pdf'))),x:Math.round(40+helv.widthOfTextAtSize(prefix,20)+helv.widthOfTextAtSize(secret,20)/2),y:800-600-7})
 assert.deepEqual(hitPixel[0],[0,0,0,255],'The word lies under an opaque mask');assert.deepEqual(hitPixel[1],[255,255,255,255],'Only the word is masked, not the page')
 // T23.1: comments outside the areas stay real comments in the export, a comment touching an area falls away; the dialog says both, the export names what was burned in, and the old page stays (pale) while it is rebuilt.
 {const notes=await PDFDocument.create(),nf=await notes.embedFont(StandardFonts.Helvetica),np=notes.addPage([600,800]);whiteShadingFirst(notes,np);np.drawText('KOMMENTAR-SEITE',{x:40,y:600,size:20,font:nf})
  await pdfInput(p).setInputFiles({name:'notes.pdf',mimeType:'application/pdf',buffer:Buffer.from(await notes.save())});await p.locator('.bar-file').filter({hasText:'notes.pdf'}).waitFor();await p.locator('.pages .page canvas[data-render-state="ready"]').first().waitFor()
  const first=p.locator('.pages .page').first();await first.scrollIntoViewIfNeeded()
  await chooseTool(p,'Ausfüllen');await drag(0,60,250,60,250);await p.locator('.textbox textarea').fill('ERGAENZUNG');await p.locator('.textbox textarea').press('Escape')
  await chooseTool(p,'Kommentieren');await first.click({position:{x:200,y:220}});await p.getByRole('textbox',{name:'Kommentartext'}).fill('GEHEIM-NOTIZ');await p.getByRole('button',{name:'Fertig',exact:true}).click()
  await first.click({position:{x:40,y:560}});await p.getByRole('textbox',{name:'Kommentartext'}).fill('BLEIBT-NOTIZ');await p.getByRole('button',{name:'Fertig',exact:true}).click()
  await p.waitForFunction(()=>document.querySelectorAll('.comment-pin').length===2);await returnToSelection(p)
  await chooseTool(p,'Schwärzen');await drag(0,30,160,390,310);await p.locator('.redaction-overlay.selected').waitFor()
  await btn('Schwärzung anwenden …').click();const confirm=p.getByRole('dialog',{name:'Endgültig schwärzen?'});await confirm.waitFor();await confirm.locator('.redaction-plan').waitFor()
  assert.deepEqual(await confirm.locator('.redaction-plan li').allInnerTexts(),['Seite 1 wird zum Bild: Unter einem Bereich liegt ein Muster oder Farbverlauf, den die App nicht zuschneiden kann. Text auf dieser Seite ist danach nicht mehr markier- oder durchsuchbar.'])
  assert.deepEqual(await confirm.locator('.redaction-impact li').allInnerTexts(),['1 Textfeld reicht in einen Bereich und wird fest in die Seite übernommen.','Kommentar #1 „GEHEIM-NOTIZ“ liegt im geschwärzten Bereich und entfällt.','1 Kommentar bleibt als Kommentar erhalten.'])
  assert.match(await confirm.getAttribute('aria-describedby'),/redaction-impact/)
  await p.evaluate(()=>{window.__rebuild={pale:false,empty:false};const look=()=>{const pages=document.querySelector('.pages[data-rebuilding]');if(pages?.querySelector('.page canvas')&&getComputedStyle(pages.querySelector('.page')).opacity<1)window.__rebuild.pale=true;if(document.body.textContent.includes('Seitenansicht wird aktualisiert'))window.__rebuild.empty=true};window.__rebuildTimer=setInterval(look,25)})
  await confirmRedaction(p);await p.waitForFunction(()=>!document.querySelector('.redaction-overlay')&&!document.querySelector('.pages[data-rebuilding]'))
  const rebuild=await p.evaluate(()=>{clearInterval(window.__rebuildTimer);return window.__rebuild});assert.deepEqual(rebuild,{pale:true,empty:false},'The old page stays pale while it is rebuilt, never an empty area')
  await p.waitForFunction(()=>document.querySelectorAll('.comment-pin').length===1);assert.match(await p.locator('.comment-pin').getAttribute('aria-label'),/BLEIBT-NOTIZ/)
  const event=p.waitForEvent('download');await btn('Exportieren').click();const summary=p.locator('.export-summary');await summary.waitFor()
  assert.equal(await summary.innerText(),'Im Export: 1 Seite geschwärzt · 1 Ergänzung fest in die Seite übernommen · 1 Kommentar')
  await confirmDefaultExport(p);await (await event).saveAs(join(out,'notes.pdf'))
  const exportedNotes=await PDFDocument.load(readFileSync(join(out,'notes.pdf'))),annots=exportedNotes.getPage(0).node.Annots()?.asArray().map(ref=>exportedNotes.context.lookup(ref))??[]
  const texts=annots.filter(a=>a.get(PDFName.of('Subtype'))?.toString()==='/Text').map(a=>a.lookup(PDFName.of('Contents')).decodeText())
  assert.deepEqual(texts,['BLEIBT-NOTIZ'],'Only the comment outside the area is exported, as a text annotation')
  {const notesText=(await parsed(new Uint8Array(readFileSync(join(out,'notes.pdf')))))[0].text;assert.ok(!notesText.includes('GEHEIM'),'Nothing of the dropped note is in the page');assert.ok(!notesText.includes('ERGAENZUNG'),'The burned addition is no text')}}
 // T24.1: a frame over half a line snaps to the whole line; Alt draws freely, the dialog warns and „Zeile ganz abdecken“ fixes it as one undoable step; the export check never says „keine Probleme“ after redacting and names cut text.
 {const ibanDoc=await PDFDocument.create(),hf=await ibanDoc.embedFont(StandardFonts.Helvetica),ip=ibanDoc.addPage([600,800]),iban='DE12 5001 0517 0648 4898 90';whiteShadingFirst(ibanDoc,ip)
  ip.drawText('IBAN '+iban,{x:40,y:600,size:20,font:hf});ip.drawText('OFFEN-BLEIBT',{x:40,y:400,size:20,font:hf})
  await pdfInput(p).setInputFiles({name:'iban.pdf',mimeType:'application/pdf',buffer:Buffer.from(await ibanDoc.save())});await p.locator('.bar-file').filter({hasText:'iban.pdf'}).waitFor();await p.locator('.pages .page canvas[data-render-state="ready"]').first().waitFor()
  const sheet=p.locator('.pages .page').first();await sheet.scrollIntoViewIfNeeded();const zoom=(await sheet.boundingBox()).width/600
  // The line's baseline lies 200 pt from the top, its glyphs reach about 14 pt above and 4 pt below: the frame takes only the lower half.
  const half=async alt=>{if(alt)await p.keyboard.down('Alt');await drag(0,30*zoom,201*zoom,560*zoom,214*zoom);if(alt)await p.keyboard.up('Alt');await p.locator('.redaction-overlay.selected').waitFor()}
  const areaBox=async()=>{const s=await sheet.boundingBox(),b=await p.locator('.redaction-overlay').first().boundingBox();return {top:(b.y-s.y)/zoom,bottom:(b.y+b.height-s.y)/zoom}}
  const described=async()=>p.locator('.redaction-overlay').first().evaluate(el=>document.getElementById(el.getAttribute('aria-describedby'))?.textContent)
  await chooseTool(p,'Schwärzen');await half(false)
  await p.locator('.redaction-overlay[data-cover="full"]').waitFor();const snapped=await areaBox()
  assert.ok(snapped.top<=188&&snapped.bottom>=203,`The frame grew to the whole line: ${JSON.stringify(snapped)}`);assert.equal(await described(),'Text ganz bedeckt.')
  await btn('Rückgängig').click();await p.waitForFunction(()=>!document.querySelector('.redaction-overlay'))
  await half(true);await p.locator('.redaction-overlay[data-cover="partial"]').waitFor();const free=await areaBox()
  assert.ok(Math.abs(free.top-201)<1.5&&Math.abs(free.bottom-214)<1.5,`Alt draws freely: ${JSON.stringify(free)}`);assert.match(await described(),/^Schneidet ein Wort an: Teile der Zeile/);await p.locator(".redaction-cut-badge").filter({hasText:"Schneidet ein Wort an"}).waitFor();assert.equal(await p.locator(".redaction-bar-cut").innerText(),"1 Bereich schneidet ein Wort an.")
  await btn('Schwärzung anwenden …').click();const dialog=p.getByRole('dialog',{name:'Endgültig schwärzen?'});await dialog.waitFor()
  assert.match(await dialog.locator('.redaction-cut').innerText(),/1 Bereich schneidet ein Wort an\./);assert.match(await dialog.getAttribute('aria-describedby'),/redaction-cut/)
  await p.screenshot({path:join(out,'cut-confirm.png')})
  await btn('Zeile ganz abdecken').click();await dialog.locator('.redaction-cut').waitFor({state:'detached'});await p.locator('.redaction-overlay[data-cover="full"]').waitFor()
  assert.equal(await dialog.getByRole('status').innerText(),'Der Bereich deckt jetzt die ganze Zeile ab.');assert.ok((await areaBox()).top<=188)
  await btn('Abbrechen').click();await btn('Rückgängig').click();await p.locator('.redaction-overlay[data-cover="partial"]').waitFor();await btn('Wiederholen').click();await p.locator('.redaction-overlay[data-cover="full"]').waitFor()
  await btn('Schwärzung anwenden …').click();await dialog.waitFor();assert.equal(await dialog.locator('.redaction-cut').count(),0,'No warning once the line is covered')
  await confirmRedaction(p);await p.waitForFunction(()=>!document.querySelector('.redaction-overlay')&&!document.querySelector('.pages[data-rebuilding]'))
  const ibanEvent=p.waitForEvent('download');await btn('Exportieren').click();const check=p.locator('.export-check');await check.locator('.export-redaction-checked').waitFor()
  const checkText=await check.innerText();assert.ok(!checkText.includes('keine Probleme'),'After redacting the check never says „keine Probleme gefunden“');assert.match(checkText,/Kein Schwärzungsbereich schneidet ein erkanntes Wort an. Nicht prüfen lässt sich Text in Bildern/)
  // T24.2: the export says it is redacted, and the finished state names the difference to the original.
  assert.equal(await exportName(p).inputValue(),'iban-geschwärzt.pdf');await confirmExportRisks(p);await exportDialog(p).getByRole('button',{name:DOWNLOAD}).click()
  const ibanDownload=await ibanEvent;assert.equal(ibanDownload.suggestedFilename(),'iban-geschwärzt.pdf');const ibanDone=exportDone(p,'iban-geschwärzt.pdf');await ibanDone.waitFor()
  assert.match(await ibanDone.innerText(),/Das Original „iban\.pdf“ bleibt unverändert und enthält die geschwärzten Inhalte noch\./);await finishExport(p);await ibanDownload.saveAs(join(out,'iban.pdf'))
  const ibanText=(await parsed(new Uint8Array(readFileSync(join(out,'iban.pdf')))))[0].text;assert.ok(!ibanText.includes('5001')&&!ibanText.includes('IBAN'),'The line is gone from the export');assert.equal(ibanText,'','The rebuilt page carries no text')
  // Applied while still cut: the export check names it and asks before exporting.
  await btn('Rückgängig').click();await p.locator('.redaction-overlay[data-cover="full"]').waitFor();await btn('Rückgängig').click();await p.locator('.redaction-overlay[data-cover="partial"]').waitFor()
  await btn('Schwärzung anwenden …').click();await dialog.locator('.redaction-cut').waitFor();await confirmRedaction(p);await p.waitForFunction(()=>!document.querySelector('.redaction-overlay')&&!document.querySelector('.pages[data-rebuilding]'))
  await btn('Exportieren').click();const cut=p.locator('.export-cut');await cut.waitFor();assert.match(await cut.innerText(),/1 Bereich auf Seite 1 schneidet ein Wort an\./)
  assert.ok(!(await p.locator('.export-check').innerText()).includes('keine Probleme'));assert.equal(await p.getByRole('button',{name:/herunterladen$/}).isDisabled(),true,'Export waits for a decision')
  await p.screenshot({path:join(out,'cut-export.png')});await p.locator('.export-dialog').getByRole('button',{name:'Abbrechen',exact:true}).click()}
 // T25.1: „Alle Treffer schwärzen“ covers whole words only; a frame snaps to whole words and number groups; an area that ends inside the IBAN is named, „Wort ganz abdecken“ fixes it in one undoable step, and the export never says „nichts angeschnitten“ and leads straight back.
 {const wordDoc=await PDFDocument.create(),wf=await wordDoc.embedFont(StandardFonts.Helvetica),wp=wordDoc.addPage([600,800]);whiteShadingFirst(wordDoc,wp)
  wp.drawText('IBAN DE89 3704 0044 0532 0130 00, Sparkasse',{x:40,y:600,size:20,font:wf});wp.drawText('Vermietet an die Mieterin, Miete',{x:40,y:400,size:20,font:wf})
  await pdfInput(p).setInputFiles({name:'wort.pdf',mimeType:'application/pdf',buffer:Buffer.from(await wordDoc.save())});await p.locator('.bar-file').filter({hasText:'wort.pdf'}).waitFor();await p.locator('.pages .page canvas[data-render-state="ready"]').first().waitFor()
  const sheet=p.locator('.pages .page').first();await sheet.scrollIntoViewIfNeeded();const zoom=(await sheet.boundingBox()).width/600
  const x=text=>40+wf.widthOfTextAtSize(text,20),groupEnd=x('IBAN DE89 3704 0044 0532 0130 00,'),nextWord=x('IBAN DE89 3704 0044 0532 0130 00, ')
  const overlayBoxes=async()=>{const s=await sheet.boundingBox();return (await p.locator('.redaction-overlay').evaluateAll(els=>els.map(el=>el.getBoundingClientRect().toJSON()))).map(b=>({left:(b.x-s.x)/zoom,right:(b.x+b.width-s.x)/zoom}))}
  const right=async()=>(await overlayBoxes())[0].right
  const described=async()=>p.locator('.redaction-overlay').first().evaluate(el=>document.getElementById(el.getAttribute('aria-describedby'))?.textContent)
  // Search: „miete“ is also part of „Vermietet“ and „Mieterin“; marking all hits covers those words whole, never a part of them.
  await p.keyboard.press('Control+f');await p.getByRole('textbox',{name:'Suchtext',exact:true}).fill('miete');await p.waitForFunction(()=>document.querySelector('.search-controls [role="status"]')?.textContent==='1 / 3')
  assert.match(await p.locator('.search-in-words').innerText(),/^2 Treffer sind Teil längerer Wörter/)
  await redactAllHitsButton(p).click();await p.waitForFunction(()=>{const all=[...document.querySelectorAll('.redaction-overlay')];return all.length===3&&all.every(el=>el.dataset.cover==='full')})
  const marked=(await overlayBoxes()).sort((a,b)=>a.left-b.left);assert.ok(marked[0].left<=40.5&&marked[0].right>=x('Vermietet')-0.5,`„Vermietet“ is covered whole: ${JSON.stringify(marked[0])}`)
  await btn('Rückgängig').click();await p.waitForFunction(()=>!document.querySelector('.redaction-overlay'));await p.keyboard.press('Escape')
  const frame=async alt=>{if(alt)await p.keyboard.down('Alt');await drag(0,30*zoom,182*zoom,x('IBAN DE89 3704 0044 05')*zoom,208*zoom);if(alt)await p.keyboard.up('Alt');await p.locator('.redaction-overlay.selected').waitFor()}
  await chooseTool(p,'Schwärzen');await frame(false);await p.locator('.redaction-overlay[data-cover="full"]').waitFor()
  const snappedRight=await right();assert.ok(snappedRight>=groupEnd-1&&snappedRight<nextWord,`The frame grew to the end of the number group, not into the next word: ${snappedRight} (${groupEnd}–${nextWord})`)
  await btn('Rückgängig').click();await p.waitForFunction(()=>!document.querySelector('.redaction-overlay'))
  await frame(true);await p.locator('.redaction-overlay[data-cover="partial"]').waitFor();assert.ok(await right()<groupEnd-20,'Alt draws freely')
  assert.match(await described(),/^Schneidet ein Wort an: der Rest des Worts/);await p.locator(".redaction-cut-badge").filter({hasText:"Schneidet ein Wort an"}).waitFor();assert.equal(await p.locator(".redaction-bar-cut").innerText(),"1 Bereich schneidet ein Wort an.")
  await btn('Schwärzung anwenden …').click();const dialog=p.getByRole('dialog',{name:'Endgültig schwärzen?'});await dialog.waitFor()
  assert.match(await dialog.locator('.redaction-cut').innerText(),/1 Bereich schneidet ein Wort an\./)
  await p.screenshot({path:join(out,'word-confirm.png')})
  await btn('Wort ganz abdecken').click();await dialog.locator('.redaction-cut').waitFor({state:'detached'});await p.locator('.redaction-overlay[data-cover="full"]').waitFor()
  assert.equal(await dialog.getByRole('status').innerText(),'Der Bereich deckt jetzt das ganze Wort ab.');assert.ok(await right()>=groupEnd-1)
  await btn('Abbrechen').click();await btn('Rückgängig').click();await p.locator('.redaction-overlay[data-cover="partial"]').waitFor()
  // Applied while it still ends inside the IBAN: the export names it and leads straight back.
  await btn('Schwärzung anwenden …').click();await dialog.locator('.redaction-cut').waitFor();await confirmRedaction(p);await p.waitForFunction(()=>!document.querySelector('.redaction-overlay')&&!document.querySelector('.pages[data-rebuilding]'))
  await btn('Exportieren').click();const cut=p.locator('.export-cut');await cut.waitFor();assert.match(await cut.innerText(),/1 Bereich auf Seite 1 schneidet ein Wort an\./)
  assert.ok(!(await p.locator('.export-check').innerText()).includes('Kein Schwärzungsbereich'),'Never „nichts angeschnitten“ while a word rest stays')
  // T35.3: nothing starts while the cut word waits for a decision: not Enter in the name field (the browser sends no form past a
  // locked default button), and not a submit that bypasses the button (the dialog checks the open point itself).
  await exportName(p).press('Enter');await exportDialog(p).locator('form').evaluate(form=>form.requestSubmit())
  await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  assert.equal(await p.locator('.export-check .export-confirm input').first().isDisabled(),false,'Neither Enter nor a direct submit started the export past the open check')
  assert.equal(await exportName(p).isDisabled(),false,'The dialog still waits in its settings')
  await p.screenshot({path:join(out,'word-export.png')})
  await btn('Schwärzen rückgängig machen und Text ganz abdecken').click();await p.locator('.export-dialog').waitFor({state:'detached'})
  await p.locator('.redaction-overlay[data-cover="full"]').waitFor();assert.ok(await right()>=groupEnd-1,'The repair covers the whole number group')
  await p.locator('.redaction-bar').filter({hasText:'Schwärzen rückgängig gemacht, der Bereich deckt jetzt ganze Wörter ab.'}).waitFor()
  await btn('Schwärzung anwenden …').click();await dialog.waitFor();assert.equal(await dialog.locator('.redaction-cut').count(),0,'Nothing cut after the repair')
  await confirmRedaction(p);await p.waitForFunction(()=>!document.querySelector('.redaction-overlay')&&!document.querySelector('.pages[data-rebuilding]'))
  const wordEvent=p.waitForEvent('download');await btn('Exportieren').click();await p.locator('.export-check .export-redaction-checked').waitFor()
  assert.match(await p.locator('.export-check').innerText(),/Kein Schwärzungsbereich schneidet ein erkanntes Wort an./);assert.equal(await p.locator('.export-cut').count(),0)
  await confirmExportRisks(p);await exportDialog(p).getByRole('button',{name:DOWNLOAD}).click();const wordDownload=await wordEvent;await finishExport(p);await wordDownload.saveAs(join(out,'wort.pdf'))
  const restPixel=await p.evaluate(async({data,x,y})=>{const {getDocument,GlobalWorkerOptions}=await import('/node_modules/pdfjs-dist/build/pdf.mjs');GlobalWorkerOptions.workerSrc='/node_modules/pdfjs-dist/build/pdf.worker.min.mjs';const task=getDocument({data:new Uint8Array(data)}),doc=await task.promise;try{const page=await doc.getPage(1),v=page.getViewport({scale:1}),canvas=document.createElement('canvas');canvas.width=Math.ceil(v.width);canvas.height=Math.ceil(v.height);await page.render({canvas,viewport:v}).promise;return Array.from(canvas.getContext('2d').getImageData(x,y,1,1).data)}finally{await task.destroy()}},{data:Array.from(readFileSync(join(out,'wort.pdf'))),x:Math.round(x('IBAN DE89 3704 0044 0532 ')+wf.widthOfTextAtSize('0130',20)/2),y:800-600-7})
  assert.deepEqual(restPixel,[0,0,0,255],'The rest of the IBAN („0130“) lies under the mask too')}
 assert.equal((await PDFDocument.load(bytes)).getForm().getTextField('Private').getText(),'SECRET-FIELD');assert.deepEqual(errors,[])
 console.log('PASS T25.1 frames snap to whole words and number groups, an area ending inside the IBAN is named with „Wort ganz abdecken“ (undoable), the export never says „nichts angeschnitten“ and its repair button undoes and covers the word, „Alle Treffer schwärzen“ covers whole words only; half-hit frames snap to whole lines, Alt draws freely, the dialog warns about cut text and „Zeile ganz abdecken“ fixes it undoably, the export check names cut text and never says „keine Probleme“ after redacting; comments outside the areas stay as annotations, touching ones fall away, dialog and export name it, old page stays pale while rebuilt; real black/white 300-dpi redaction; selection and „Alle Treffer schwärzen“ as pending, undoable areas (textbox hit left out) with masked, non-extractable export; lock hint leaves the solving buttons free; short confirmation with focus on Abbrechen; all four corner grips + moving; pending/export blocking + draft reload; confirmation/cancel; native fields and pre-existing overlay text removed from affected output; unaffected page remains vector + native; undo/redo; durable applied draft; normal replacement textbox + selectable exported text; desktop/mobile viewport; source immutable; no page errors.')
}finally{await browser.close()}
})
