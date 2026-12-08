import { expect,test } from 'vitest'
import { createRedaction } from '../../src/core/redactions'
test('a backwards drag produces a clamped displayed-page rectangle with independent expected bounds',()=>{
 const mark=createRedaction('p',{x:300,y:400},{x:-20,y:100},{width:250,height:350},'white')
 expect(mark && [mark.pageId,mark.x,mark.y,mark.width,mark.height,mark.fill]).toEqual(['p',0,100,250,250,'white'])
})

import { moveRedaction,resizeRedaction,replaceRedactions,applyRedactionResult,validateRedactions } from '../../src/core/redactions'
import { EditorStore } from '../../src/core/editorStore'
import { type DocumentPage } from '../../src/core/pages'
const page:DocumentPage={id:'p',name:'Page',sourceId:'original',sourceIndex:0,box:{x:0,y:0,width:100,height:100},unit:1,rotation:0}
const mark={id:'r',pageId:'p',x:10,y:20,width:30,height:40,fill:'black' as const}
test('all four corner grips preserve the opposite corner; moves and crossing drags stay on-page',()=>{
 const size={width:100,height:100}
 expect(resizeRedaction(mark,'nw',-5,10,size)).toMatchObject({x:5,y:20,width:35,height:50})
 expect(resizeRedaction(mark,'ne',5,10,size)).toMatchObject({x:10,y:20,width:35,height:50})
 expect(resizeRedaction(mark,'sw',-5,-10,size)).toMatchObject({x:5,y:10,width:35,height:50})
 expect(resizeRedaction(mark,'se',5,-10,size)).toMatchObject({x:10,y:10,width:35,height:50})
 expect(resizeRedaction(mark,'nw',100,-100,size)).toMatchObject({x:38,y:20,width:2,height:2})
 expect(moveRedaction(mark,-50,500,size)).toMatchObject({x:0,y:60,width:30,height:40})
 expect(createRedaction('p',{x:1,y:1},{x:2,y:2},size,'black')).toBeNull()
 expect(()=>validateRedactions([{...mark,x:80}],[page])).toThrow(/Ungültiger/)
})
test('pending edits and applying a replacement page are atomic undoable snapshots; unaffected overlays and form values survive',()=>{
 const store=new EditorStore(),other={...page,id:'q',sourceIndex:1}
 const overlays=[{id:'private',pageId:page.id,x:1,y:20,text:'old',font:'helvetica' as const,fontSize:14,bold:false,italic:false,underline:false},{id:'public',pageId:'q',x:1,y:20,text:'keep',font:'helvetica' as const,fontSize:14,bold:false,italic:false,underline:false}]
 store.restore({ overlays: overlays, pages: [page,other], pageSources: [], formValues: {'field':'native'} })
 const input=[mark];store.dispatch(replaceRedactions(store.state,input));input[0]={...mark,x:70};store.undo();store.redo();expect(store.state.redactions![0].x).toBe(10)
 const raster={...page,sourceId:'raster',redacted:true,hasForms:false},source={id:'raster',bytes:new Uint8Array([1]).buffer}
 store.dispatch(applyRedactionResult(store.state,{source,replacements:[raster],newText:[],burned:['private']}))
 expect(store.state.pages?.[0].redacted).toBe(true);expect(store.state.overlays.map(o=>o.id)).toEqual(['public']);expect(store.state.redactions).toEqual([]);expect(store.state.formValues).toEqual({'field':'native'})
 store.undo();expect(store.state.pages?.[0].sourceId).toBe('original');expect(store.state.redactions).toEqual([mark]);expect(store.state.overlays).toEqual(overlays)
 store.redo();expect(store.state.pages?.[0].redacted).toBe(true)
})
test('applying keeps comments outside the areas, drops those touching an area, drops only the burned additions and counts them (R25)',()=>{
 const store=new EditorStore(),wide={...page,box:{x:0,y:0,width:600,height:800}},area={id:'r',pageId:'p',x:100,y:400,width:200,height:100,fill:'black' as const}
 const comment=(id:string,x:number,y:number)=>({kind:'comment' as const,id,pageId:'p',x,y,note:'Notiz',createdAt:1})
 const box={id:'t',pageId:'p',x:50,y:600,text:'Max',font:'helvetica' as const,fontSize:12,bold:false,italic:false,underline:false}
 const kept={...box,id:'k',y:100}
 store.restore({overlays:[box,kept,comment('outside',20,700),comment('inside',150,480)],pages:[{...wide,burned:1,redacted:true}],pageSources:[],redactions:[area]})
 const raster={...wide,burned:1,sourceId:'raster',redacted:true},source={id:'raster',bytes:new Uint8Array([1]).buffer}
 store.dispatch(applyRedactionResult(store.state,{source,replacements:[raster],newText:[],burned:['t']}))
 expect(store.state.overlays.map(o=>o.id)).toEqual(['k','outside']);expect(store.state.pages?.[0].burned).toBe(2)
 store.undo();expect(store.state.overlays.map(o=>o.id)).toEqual(['t','k','outside','inside']);expect(store.state.pages?.[0].burned).toBe(1)
})
test('applying remembers per page how many areas cut text; a page whose earlier redaction was not measured stays unknown',()=>{
 const store=new EditorStore(),wide={...page,box:{x:0,y:0,width:600,height:800}},area={id:'r',pageId:'p',x:100,y:400,width:200,height:100,fill:'black' as const}
 store.restore({overlays:[],pages:[wide,{...wide,id:'q',redacted:true},{...wide,id:'s',redacted:true,cut:1}],pageSources:[],redactions:[area,{...area,id:'r2',pageId:'q'},{...area,id:'r3',pageId:'s'}]})
 const source={id:'raster',bytes:new Uint8Array([1]).buffer},raster=(id:string)=>({...wide,id,sourceId:'raster',redacted:true})
 store.dispatch(applyRedactionResult(store.state,{source,replacements:[raster('p'),raster('q'),raster('s')],newText:[]},new Map([['p',1],['q',0],['s',2]])))
 expect(store.state.pages?.map(p=>p.cut)).toEqual([1,undefined,3])
 store.undo();expect(store.state.pages?.map(p=>p.cut)).toEqual([undefined,undefined,1])
})
