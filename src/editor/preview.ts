import {t} from '../../shared/i18n'
import type {EditorView} from '@codemirror/view'
import type {Text} from '@codemirror/state'
import type {EditFile} from '../../native/shared'
import {renderDocument,type DocumentView} from '../render'
import {el} from '../ui'

export type Layout='source'|'both'|'preview'
export const liveLimit=220000

// Interpolate between corresponding Markdown blocks, including the first
// and last scroll positions. If raw HTML changes the number of blocks we
// can still fall back to proportional scrolling without guessing line numbers.
export function project(value:number,pairs:[number,number][],reverse=false) {
  const x=reverse?1:0,y=reverse?0:1
  for(let i=1;i<pairs.length;i++) {
    const a=pairs[i-1],b=pairs[i]
    if(value<=b[x] && b[x]>a[x])
      return Math.round(a[y]+Math.max(0,(value-a[x])/(b[x]-a[x]))*(b[y]-a[y]))
  }
  return pairs.at(-1)?.[y]||0
}

export function livePreview(view:EditorView,pane:HTMLElement,file:()=>EditFile,layout:()=>Layout,
    toast:(message:string)=>void,signal:AbortSignal) {
  const article=el('article')
  const stale=el('button',t('更新预览'),'edit-refresh')
  const source=view.scrollDOM
  const listeners={signal,passive:true}
  pane.append(article,stale)
  stale.hidden=true
  let previous:DocumentView|undefined,doc:Text|undefined
  let lines:number[]=[],pairs:[number,number][]=[]
  let timer=0,frame=0,deadline=0
  let sentToSource=-1,sentToPane=-1

  function measure() {
    const maxCode=Math.max(0,source.scrollHeight-source.clientHeight)
    const maxPage=Math.max(0,pane.scrollHeight-pane.clientHeight)
    pairs=[[0,0]]
    const children=article.children
    if(lines.length===children.length && doc===view.state.doc) {
      const stride=Math.max(1,Math.ceil(lines.length/350))
      const origin=pane.getBoundingClientRect().top-pane.scrollTop
      for(let i=0;i<lines.length;i+=stride) {
        if(lines[i]>doc.lines) break
        const y=children[i].getBoundingClientRect().top-origin
        const x=view.lineBlockAt(doc.line(lines[i]).from).top+view.documentPadding.top
        const [lastX,lastY]=pairs[pairs.length-1]
        if(x>lastX && y>lastY && x<maxCode && y<maxPage) pairs.push([x,y])
      }
    }
    pairs.push([maxCode,maxPage])
  }

  function sync(reverse=false) {
    if(layout()!=='both' || !doc || signal.aborted) return
    if(!pairs.length) measure()
    // A short document can fit in one pane while a tall image fills several
    // screens in the other. Keep the longer pane independently scrollable.
    const [codeHeight,pageHeight]=pairs[pairs.length-1]
    if(!codeHeight || !pageHeight) return
    if(reverse) {
      sentToSource=project(pane.scrollTop,pairs,true)
      source.scrollTop=sentToSource
    } else {
      sentToPane=project(source.scrollTop,pairs)
      pane.scrollTop=sentToPane
    }
  }
  function relayout() {
    pairs=[]
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(()=>sync())
  }
  const observer=new ResizeObserver(relayout)
  observer.observe(article)
  observer.observe(source)
  observer.observe(view.contentDOM)
  source.addEventListener('scroll',()=>{
    const skip=Math.abs(source.scrollTop-sentToSource)<1
    sentToSource=-1
    if(!skip) sync()
  },listeners)
  pane.addEventListener('scroll',()=>{
    const skip=Math.abs(pane.scrollTop-sentToPane)<1
    sentToPane=-1
    if(!skip) sync(true)
  },listeners)
  pane.onclick=e=>{
    const a=(e.target as Element).closest('a')
    if(!a) return
    e.preventDefault()
    const href=a.getAttribute('href')||''
    if(href.startsWith('#')) {
      try {
        const target=previous?.anchors.get(decodeURIComponent(href.slice(1)))
        if(target) {target.scrollIntoView();return}
      } catch { /* malformed fragment */ }
    }
    toast(t('回到阅读后可打开此链接'))
  }
  pane.onauxclick=e=>e.preventDefault()
  function paint(force=false) {
    if(signal.aborted || layout()==='source') return
    clearTimeout(timer)
    deadline=0
    const current=view.state.doc
    if(!force && current===doc) return
    if(view.composing) {timer=window.setTimeout(()=>paint(force),200);return}
    const data=file()
    previous?.dispose()
    previous=undefined
    stale.hidden=true
    lines=[]
    doc=current
    try {
      previous=renderDocument(article,{...data,text:current.toString(),modified:0},false,toast,lines)
      const snapshot=previous
      if(snapshot.hasMedia) void snapshot.loaded.then(()=>{if(previous===snapshot) relayout()})
    } catch {
      article.replaceChildren(el('p',t('暂时无法排版，内容仍保留在编辑区。'),'empty-doc'))
    }
    relayout()
  }
  function schedule() {
    if(layout()==='source') return
    clearTimeout(timer)
    const size=view.state.doc.length
    if(size>liveLimit) {
      stale.hidden=false
      return
    }
    if(!deadline) deadline=performance.now()+1200
    timer=window.setTimeout(()=>paint(),Math.min(size>50000?500:190,deadline-performance.now()))
  }
  function show() {
    clearTimeout(timer)
    if(layout()==='source') {
      previous?.dispose()
      previous=undefined
      doc=undefined
      article.replaceChildren()
      stale.hidden=true
    } else {
      paint(true)
      relayout()
    }
  }
  signal.addEventListener('abort',()=>{
    clearTimeout(timer)
    cancelAnimationFrame(frame)
    previous?.dispose()
    previous=undefined
    observer.disconnect()
  })
  stale.onclick=()=>paint(true)
  return {schedule,show,relayout,stats:()=>doc===view.state.doc?previous?.stats:undefined}
}
