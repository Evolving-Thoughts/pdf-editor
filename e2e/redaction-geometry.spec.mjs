// qa: dev-server (test hooks, /src modules or page.route)
import { collectErrors } from './browser-helper.mjs'
import { PDFDocument, PDFName, PDFNumber, degrees } from 'pdf-lib'
import assert from 'node:assert/strict'
import { whiteShadingFirst } from '../scripts/fixtures/fallback-shading.mjs'
import { test } from './smoke-fixtures.mjs'

test('redaction-geometry', async ({ launchBrowser, baseURL }) => {
const browser=await launchBrowser()
const page=await browser.newPage(),errors=[];collectErrors(page, errors)
try {
 await page.goto(baseURL??'http://localhost:5220')
 for(const rotation of [0,90,180,270]) {
  const doc=await PDFDocument.create(),a=doc.addPage([400,600]),b=doc.addPage([400,600])
  // The image path (T26.4): the shading sends this page to the fallback.
  whiteShadingFirst(doc,a);a.drawText('SECRET-ROTATION',{x:80,y:350,size:20});a.setCropBox(50,20,300,500);a.setRotation(degrees(rotation));a.node.set(PDFName.of('UserUnit'),PDFNumber.of(2));b.drawText('PUBLIC-UNCHANGED')
  const bytes=await doc.save(),expected=rotation%180?{width:1000,height:600}:{width:600,height:1000}
  const result=await page.evaluate(async({data,expected})=>{
   const {inspectPages,exportPageDocument}=await import('/src/core/pdf/pageOperations.ts'),{prepareRedaction}=await import('/src/core/pdf/redactDocument.ts'),{browserRedactionEnv}=await import('/src/core/pdf/redactionEnv.ts'),{loadPdf}=await import('/src/core/pdf/loadPdf.ts'),env=browserRedactionEnv()
   const original=new Uint8Array(data),pages=await inspectPages(original,'rotated'),mark={id:'literal',pageId:pages[0].id,x:100,y:80,width:80,height:60,fill:'black'}
   const state={pages,pageSources:[],overlays:[],redactions:[mark]},prepared=await prepareRedaction(original,state,env)
   const manifest=pages.map(p=>prepared.replacements.find(r=>r.id===p.id)??p),out=await exportPageDocument(original,[prepared.source],manifest,prepared.newText)
   const pdf=await loadPdf('result',out),size=await pdf.getPageSize(1),canvas=document.createElement('canvas');await pdf.renderPage(1,canvas,1)
   const pixel=Array.from(canvas.getContext('2d').getImageData(120,expected.height-100,1,1).data)
   await pdf.destroy()
   const {getDocument,GlobalWorkerOptions}=await import('/node_modules/pdfjs-dist/build/pdf.mjs');GlobalWorkerOptions.workerSrc='/node_modules/pdfjs-dist/build/pdf.worker.min.mjs';const task=getDocument({data:out}),d=await task.promise
   const texts=[];for(let i=1;i<=2;i++)texts.push((await (await d.getPage(i)).getTextContent()).items.map(t=>t.str??'').join(' '));await task.destroy()
   const white=await prepareRedaction(original,{...state,redactions:[{...mark,x:0,y:0,width:expected.width,height:expected.height,fill:'white'}]},env);
   return {size,pixel,texts,newPage:prepared.replacements[0],plan:prepared.plans[0],suggestion:white.newText[0]}
  },{data:Array.from(bytes),expected})
  assert.deepEqual(result.plan,{kind:'raster',pageId:result.newPage.id,reason:'pattern-or-shading'});assert.deepEqual(result.size,expected);assert.deepEqual(result.pixel,[0,0,0,255]);assert.equal(result.texts[0],'');assert.ok(result.texts[1].includes('PUBLIC-UNCHANGED'));assert.equal(result.newPage.rotation,0);assert.equal(result.newPage.unit,1);const baselines={0:[60,660],90:[660,540],180:[540,340],270:[340,60]};assert.ok(Math.abs(result.suggestion.x-baselines[rotation][0])<.01);assert.ok(Math.abs(result.suggestion.y-baselines[rotation][1])<.01);assert.ok(Math.abs(result.suggestion.fontSize-40)<.01);assert.ok(Math.abs((result.suggestion.rotation+360)%360-rotation)<.01)
 }
 // A logo two pages draw, under an area on a page that becomes an image: the other page becomes one too, in the browser's own page images.
 const shared=await PDFDocument.create(),first=shared.addPage([400,600]),second=shared.addPage([400,600]);whiteShadingFirst(shared,first)
 const logo=await shared.embedPng(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64'))
 for(const p of [first,second]) p.drawImage(logo,{x:50,y:500,width:60,height:60});second.drawText('SEITE-ZWEI',{x:80,y:350,size:20})
 const follow=await page.evaluate(async data=>{
  const {inspectPages}=await import('/src/core/pdf/pageOperations.ts'),{prepareRedaction}=await import('/src/core/pdf/redactDocument.ts'),{browserRedactionEnv}=await import('/src/core/pdf/redactionEnv.ts');const original=new Uint8Array(data),pages=await inspectPages(original,'logo'),mark=(id,x,y)=>({id,pageId:pages[0].id,x,y,width:40,height:40,fill:'black'})
  const {loadPdf}=await import('/src/core/pdf/loadPdf.ts'),run=async redactions=>{const p=await prepareRedaction(original,{pages,pageSources:[],overlays:[],redactions},browserRedactionEnv()),pdf=await loadPdf('r',new Uint8Array(p.source.bytes)),canvas=document.createElement('canvas');await pdf.renderPage(2,canvas,1);const px=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let ink=0;for(let i=0;i<px.length;i+=4)if(px[i]<250||px[i+1]<250||px[i+2]<250)ink++;await pdf.destroy();return {reasons:p.plans.map(q=>q.reason??q.kind),ink}}
  return {touched:await run([mark('a',60,510),mark('b',200,200)]),beside:await run([mark('b',200,200)])}
 },Array.from(await shared.save()))
 assert.deepEqual(follow.touched.reasons,['pattern-or-shading','shared-object']);assert.ok(follow.touched.ink>500,'the second page still shows its text and logo');assert.deepEqual(follow.beside.reasons,['pattern-or-shading'])
 // Unsupported resource syntax must fail before publishing a command, not after replacing pages.
 // Since T26.4b inline images are read; one naming a missing colour space still cannot be checked.
 const unsupported=await PDFDocument.create();unsupported.addPage([400,600]);const other=unsupported.addPage([400,600]);other.node.set(PDFName.of('Contents'),unsupported.context.register(unsupported.context.flateStream('BI /W 1 /H 1 /BPC 8 /CS /Missing ID abc EI')))
 const failure=await page.evaluate(async data=>{
  const {inspectPages}=await import('/src/core/pdf/pageOperations.ts'),{prepareRedaction}=await import('/src/core/pdf/redactDocument.ts'),{browserRedactionEnv}=await import('/src/core/pdf/redactionEnv.ts');const original=new Uint8Array(data),pages=await inspectPages(original,'unsafe');const state={pages,overlays:[],redactions:[{id:'one',pageId:pages[0].id,x:10,y:10,width:20,height:20,fill:'black'}]},before=JSON.stringify(state)
  try{await prepareRedaction(original,state,browserRedactionEnv());return {error:false}}catch(e){return {error:String(e),unchanged:before===JSON.stringify(state)}}
 },Array.from(await unsupported.save()))
 assert.ok(failure.error.includes('nicht unterstützt'));assert.equal(failure.unchanged,true)
 const huge=await PDFDocument.create();whiteShadingFirst(huge,huge.addPage([3000,3000]))
 const budget=await page.evaluate(async data=>{
  const {inspectPages}=await import('/src/core/pdf/pageOperations.ts'),{prepareRedaction}=await import('/src/core/pdf/redactDocument.ts'),{browserRedactionEnv}=await import('/src/core/pdf/redactionEnv.ts');const original=new Uint8Array(data),pages=await inspectPages(original,'huge'),state={pages,overlays:[],redactions:[{id:'one',pageId:pages[0].id,x:10,y:10,width:20,height:20,fill:'black'}]},before=JSON.stringify(state);try{await prepareRedaction(original,state,browserRedactionEnv());return {error:false}}catch(e){return {error:String(e),unchanged:before===JSON.stringify(state)}}
 },Array.from(await huge.save()))
 assert.ok(budget.error.includes('zu groß'));assert.equal(budget.unchanged,true);assert.deepEqual(errors,[])
 console.log('PASS 0/90/180/270 rotation + nonzero crop origin + UserUnit 2: literal output dimensions, opaque mask pixels, no original text, untouched vector page; unsupported inline-image source and oversized 300-dpi page fail atomically.')
} finally {await browser.close()}
})
