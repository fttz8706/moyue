import {relocated} from '../native/paths'
import {prefs} from './appearance'
import {read} from './ui'
import type {Paragraph, TextIndex} from './text-index'

export type Place={ratio:number,anchor?:Paragraph,inset?:number,updated?:number}
const key='moyue.places'
const bounded=(x:number)=>Number.isFinite(x)?Math.max(0,Math.min(1,x)):0

export function savedPlaces():Record<string,Place> {
  if(!prefs.remember) return {}
  const data=read<Record<string,Place>>(key,{})
  const saved:Record<string,Place>={}
  if(typeof data==='object') for(const [path,place] of Object.entries(data)) {
    if(path.startsWith('/') && Number.isFinite(place?.ratio)) saved[path]=place
  }
  // Preserve pre-2.3 ratios until each file has a more precise position.
  for(const [path,value] of Object.entries(read<Record<string,number>>('positions',{})))
    if(path.startsWith('/') && !saved[path]) saved[path]={ratio:bounded(value)}
  return saved
}
export function clearPlaces(path?:string,next?:string) {
  if(path) {
    const saved=savedPlaces()
    const move=relocated(path,next||'')
    for(const p of Object.keys(saved)) if(move(p)!==p) {
      if(next) saved[move(p)]=saved[p]
      delete saved[p]
    }
    localStorage.setItem(key,JSON.stringify(saved))
  } else localStorage.removeItem(key)
  localStorage.removeItem('positions')
}

type Page={article:HTMLElement,indexed:()=>TextIndex}
export function readingPosition(main:HTMLElement,getPage:()=>Page|undefined,savePath:()=>string|undefined,recent:()=>string[]) {
  let timer=0,layout:Place|undefined,page:Page|undefined
  let width=0,height=0,viewport=0
  const ratio=()=>bounded(main.scrollTop/Math.max(1,main.scrollHeight-main.clientHeight))
  function sample():Place {
    const at=ratio()
    if(!page || at===0 || at===1) return {ratio:at}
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
        return {ratio:at,anchor,inset:rect.top-box.top}
    }
    // Menus, the library and native dialogs may currently obscure the page.
    if(layout?.anchor && Math.abs(at-layout.ratio)<.00001) return layout
    return {ratio:at}
  }
  function save():Place|undefined {
    clearTimeout(timer)
    timer=0
    if(!page || page!==getPage()) return
    layout=sample()
    const path=savePath()
    if(!prefs.remember || !path || !recent().includes(path)) return layout
    try {
      const places=savedPlaces()
      places[path]={...layout,updated:Date.now()}
      const allowed=new Set(recent())
      localStorage.setItem(key,JSON.stringify(Object.fromEntries(Object.entries(places).filter(([p])=>allowed.has(p)))))
      localStorage.removeItem('positions')
    } catch { /* The current in-memory position is still usable on a full disk. */ }
    return layout
  }
  function apply(point:Place) {
    if(!page) return
    const rect=point.anchor && page.indexed().locate(point.anchor)?.getBoundingClientRect()
    if(rect?.height && Number.isFinite(point.inset))
      main.scrollTop+=rect.top-main.getBoundingClientRect().top-point.inset!
    else main.scrollTop=bounded(point.ratio)*Math.max(0,main.scrollHeight-main.clientHeight)
    layout={...point,ratio:ratio()}
  }
  function measure() {
    width=page?.article.clientWidth||0
    height=page?.article.clientHeight||0
    viewport=main.clientHeight
  }
  const observer=new ResizeObserver(()=>{
    if(!page || page!==getPage() || !main.clientHeight) return
    if(width===page.article.clientWidth && height===page.article.clientHeight && viewport===main.clientHeight) return
    measure()
    if(layout && !timer) apply(layout)
  })
  function restore(point:Place) {
    clearTimeout(timer)
    timer=0
    observer.disconnect()
    page=getPage()
    layout=undefined
    if(!page) return
    apply(point)
    measure()
    observer.observe(main)
    observer.observe(page.article)
  }
  main.addEventListener('scroll',()=>{
    clearTimeout(timer)
    timer=window.setTimeout(()=>{timer=0;save()},220)
  },{passive:true})
  window.addEventListener('beforeunload',save)
  return {save,restore,ratio}
}
