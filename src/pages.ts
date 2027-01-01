import type {DocumentData} from '../native/shared'
import {renderDocument,type DocumentView} from './render'
import {enhance} from './reading'
import {textSource,type TextIndex} from './text-index'

type Page={
  article:HTMLElement,view:DocumentView,path:string,text:string,
  indexed:()=>TextIndex,retain:boolean
}

// Keep at most one previous, expensive layout. The disk read and exact text
// comparison still happen on every switch. Pages with image/chart resources
// always re-resolve their dependencies on activation.
export function readingPages(main:HTMLElement,toast:(s:string)=>void,refresh:()=>void) {
  let active:Page|undefined,previous:Page|undefined
  function discard(page:Page) {
    page.view.dispose()
    page.article.remove()
  }
  function forget(path?:string) {
    const matches=(name:string)=>path===undefined || name===path || !!path && name.startsWith(path+'/')
    if(active && matches(active.path)) active.retain=false
    if(previous && matches(previous.path)) {discard(previous);previous=undefined}
  }
  function create(file:DocumentData,source:boolean) {
    const article=document.createElement('article')
    const view=renderDocument(article,file,source,toast,undefined,!!file.path && !source)
    enhance(article,refresh)
    const retain=!!file.path && !source && !view.hasMedia && file.text.length>=16*1024 &&
      file.text.length<=1024*1024 && article.querySelectorAll('*').length<=40000
    // The application can rename its current file in place. Remember the
    // actual path and text that produced the layout, independently of it.
    return {article,path:file.path,text:file.text,view,retain,indexed:textSource(article)}
  }
  function show(file:DocumentData,source:boolean,force=false) {
    // Finder and the tab bar can both request the already visible file.
    // Leave its selection, folds and line boxes intact on an exact match.
    if(!force && !source && active?.retain && active.path===file.path && active.text===file.text)
      return active
    let next:Page|undefined
    if(previous?.path===file.path && !source) {
      if(!force && previous.text===file.text) next=previous
      else discard(previous)
      previous=undefined
    }
    next??=create(file,source)
    if(!active) main.replaceChildren()
    else {
      if(main.contains(document.activeElement)) main.focus({preventScroll:true})
      // Refreshes can run while the reader is selecting text in the other pane.
      const selection=window.getSelection()
      if(selection && (main.contains(selection.anchorNode) || main.contains(selection.focusNode)))
        selection.removeAllRanges()
      if(active.retain && (active.path!==file.path || source)) {
        if(previous) discard(previous)
        previous=active
        previous.article.setAttribute('aria-hidden','true')
      } else discard(active)
    }
    if(next.article.isConnected) next.article.removeAttribute('aria-hidden')
    else main.append(next.article)
    active=next
    return next
  }
  function clear() {
    if(active) discard(active)
    if(previous) discard(previous)
    active=previous=undefined
  }
  return {show,forget,clear}
}
