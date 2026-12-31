import {readingHistoryLimit} from '../native/shared'
import {relocated} from '../native/paths'
import {prefs} from './appearance'
import {read} from './ui'
import type {Paragraph, TextIndex} from './text-index'

export type Place={ratio:number,anchor?:Paragraph,nearby?:Paragraph[],inset?:number,updated?:number}
const key='moyue.places',referenceKey='moyue.referencePlaces'
const bounded=(x:number)=>Number.isFinite(x)?Math.max(0,Math.min(1,x)):0

function readPlaces(storage:string):Record<string,Place> {
  if(!prefs.remember) return {}
  const data=read<Record<string,Place>>(storage,{})
  const saved:Record<string,Place>={}
  if(data && typeof data==='object') for(const [path,place] of Object.entries(data)) {
    if(path.startsWith('/') && Number.isFinite(place?.ratio)) saved[path]=place
  }
  return saved
}
export function savedPlaces() {
  const saved=readPlaces(key)
  if(!prefs.remember) return saved
  // Preserve pre-2.3 ratios until each file has a more precise position.
  for(const [path,value] of Object.entries(read<Record<string,number>>('positions',{})))
    if(path.startsWith('/') && !saved[path]) saved[path]={ratio:bounded(value)}
  return saved
}
// Keep an imported position until that document is opened, even when its
// path has not yet been explicitly authorized on this Mac. Never add it to
// history or grant access as a side effect of restoring a backup.
function recordPosition(key:string,places:Record<string,Place>,path:string,place:Place) {
  delete places[path]
  places[path]={...place,updated:Date.now()}
  localStorage.setItem(key,JSON.stringify(Object.fromEntries(Object.entries(places).slice(-readingHistoryLimit))))
}
export function rememberPlace(path:string,place:Place,recent:string[]) {
  if(!path || !recent.includes(path)) return
  recordPosition(key,savedPlaces(),path,place)
  localStorage.removeItem('positions')
}
// A reference may never have been opened on the left. Keep a separate,
// bounded list so viewing it neither changes recents nor moves the main page.
export const referencePlaces=()=>readPlaces(referenceKey)
export const savedReference=(path:string)=>referencePlaces()[path]
export function rememberReference(path:string,place:Place) {
  recordPosition(referenceKey,referencePlaces(),path,place)
}
export function clearPlaces(path?:string,next?:string) {
  for(const storage of [key,referenceKey]) {
    if(!path) {localStorage.removeItem(storage);continue}
    const saved=storage===key?savedPlaces():readPlaces(storage)
    const move=relocated(path,next||'')
    for(const p of Object.keys(saved)) if(move(p)!==p) {
      if(next) saved[move(p)]=saved[p]
      delete saved[p]
    }
    if(Object.keys(saved).length) localStorage.setItem(storage,JSON.stringify(saved))
    else localStorage.removeItem(storage)
  }
  localStorage.removeItem('positions')
}

type Page={article:HTMLElement,indexed:()=>TextIndex}
export function readingPosition(main:HTMLElement,getPage:()=>Page|undefined,record:(place:Place)=>void,toast:(message:string)=>void) {
  let timer=0,layout:Place|undefined,page:Page|undefined
  let width=0,height=0,viewport=0,anchoredAt=0,original:Place|undefined
  const ratio=()=>bounded(main.scrollTop/Math.max(1,main.scrollHeight-main.clientHeight))
  function sample():Place {
    const at=ratio()
    if(!page || at===0) return {ratio:at}
    const box=main.getBoundingClientRect()
    const left=page.article.getBoundingClientRect().left+8
    // A paragraph may start with a button, a margin, an image or a list
    // marker. Probe a few nearby lines; never scan the layout of every line.
    for(const dy of [32,54,12,86,120]) {
      const caret=document.caretPositionFromPoint(left,box.top+dy)
      if(!caret || !page.article.contains(caret.offsetNode)) continue
      // A pinned heading can be many rows away from the current reading position.
      if(caret.offsetNode.parentElement?.closest('thead')) continue
      const index=page.indexed()
      const anchor=index.paragraph(caret.offsetNode,caret.offset)
      if(!anchor) continue
      const rect=index.locate(anchor)?.getBoundingClientRect()
      if(rect && rect.height && rect.top>=box.top-64 && rect.top<box.bottom)
        return {ratio:at,anchor,nearby:index.nearby(anchor.block),inset:rect.top-box.top}
    }
    // Menus, the library and native dialogs may currently obscure the page.
    if(layout?.anchor && Math.abs(at-layout.ratio)<.00001) return layout
    return {ratio:at}
  }
  function save():Place|undefined {
    clearTimeout(timer)
    timer=0
    if(!page || page!==getPage()) return
    if(!main.clientHeight) return layout
    // A scroll debounce or navigation can run after an image changes size
    // but before ResizeObserver. Correct the offset before sampling a new
    // line, unless the reader has already scrolled away.
    adjustLayout()
    layout=sample()
    anchoredAt=main.scrollTop
    if(prefs.remember) {
      try {record(original??layout)} catch { /* The current in-memory position is still usable on a full disk. */ }
    }
    return layout
  }
  function beforeLayout() {
    // A style change can arrive before the scroll debounce. Sample the
    // current line before it moves, without writing on every zoom step.
    if(!page || page!==getPage() || !main.clientHeight || layout && Math.abs(main.scrollTop-anchoredAt)<1) return
    layout=sample()
    anchoredAt=main.scrollTop
  }
  function apply(point:Place) {
    if(!page) return
    let rect=point.anchor && page.indexed().locate(point.anchor)?.getBoundingClientRect()
    const lost=!!point.anchor && !rect?.height
    if(lost && Array.isArray(point.nearby)) {
      for(const para of point.nearby) {
        rect=para && page.indexed().locate(para)?.getBoundingClientRect()
        if(rect?.height) break
      }
    }
    if(rect?.height && Number.isFinite(point.inset))
      main.scrollTop+=rect.top-main.getBoundingClientRect().top-point.inset!
    else main.scrollTop=bounded(point.ratio)*Math.max(0,main.scrollHeight-main.clientHeight)
    anchoredAt=main.scrollTop
    layout={...point,ratio:ratio()}
    return lost
  }
  function measure() {
    width=page?.article.clientWidth||0
    height=page?.article.clientHeight||0
    viewport=main.clientHeight
  }
  function adjustLayout() {
    if(!page || page!==getPage() || !main.clientHeight) return
    if(width===page.article.clientWidth && height===page.article.clientHeight && viewport===main.clientHeight) return
    measure()
    // Several reflows can arrive within one scroll debounce. Only a real
    // departure from the previous anchor releases it. Programmatic scrolls
    // and clamping to a shorter page must not cancel the next correction.
    const expected=Math.min(anchoredAt,main.scrollHeight-main.clientHeight)
    if(layout && Math.abs(main.scrollTop-expected)<1) apply(layout)
  }
  const observer=new ResizeObserver(adjustLayout)
  function restore(point:Place,report=false) {
    clearTimeout(timer)
    timer=0
    observer.disconnect()
    page=getPage()
    layout=undefined
    if(!page) return
    if(apply(point) && report) toast('原段落有变动，已回到附近')
    measure()
    observer.observe(main)
    observer.observe(page.article)
  }
  main.addEventListener('scroll',()=>{
    clearTimeout(timer)
    timer=window.setTimeout(()=>{timer=0;save()},220)
  },{passive:true})
  window.addEventListener('beforeunload',save)
  return {save,restore,ratio,sample,beforeLayout,flush(){if(timer) save()},
    hold(place?:Place){original=place}
  }
}
