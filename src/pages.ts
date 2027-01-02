import type {DocumentData} from '../native/shared'
import {renderDocument,type DocumentView} from './render'
import {enhance} from './reading'
import {textSource,type TextIndex} from './text-index'
import {differences} from './block-diff'
import {longText,readingCache} from './reading-cache'

export type PageMode='open'|'refresh'|'update'
type Page={
  article:HTMLElement,view:DocumentView,path:string,text:string,
  indexed:()=>TextIndex,retain:boolean,small:boolean
}

// The new version has already been parsed, sanitized and enhanced in full.
// Use block alignment only to find candidates. Never trust a fingerprint
// alone, a styled paragraph, or a descendant of a list, table or disclosure.
function updateParagraphs(active:Page,next:Page) {
  const old=active.view.blocks,fresh=next.view.blocks
  if(!old || !fresh || old.snapshot.coarse || fresh.snapshot.coarse ||
    !longText(active.text) || !longText(next.text)) return false
  const changes=differences(old.snapshot,fresh.snapshot)
  if(!changes) return false
  const from=old.targets,to=fresh.targets
  const kept=new Map<HTMLElement,HTMLElement>()
  const anchored=new Set(next.view.anchors.values())
  let i=0,j=0
  function match(until:number) {
    while(j<until) {
      const a=from[i++],b=to[j++]
      if(a instanceof HTMLParagraphElement && a.parentNode===active.article &&
        b.parentNode===next.article && !anchored.has(b) && !a.hasAttributes() &&
        a.firstChild instanceof Text && a.firstChild===a.lastChild && a.isEqualNode(b))
        kept.set(b,a)
    }
  }
  for(const change of changes) {
    match(change.start)
    i=change.oldEnd
    j=change.end
  }
  match(to.length)
  if(kept.size<64 || kept.size*2<Math.max(from.length,to.length)) return false

  // The matches are in document order. Leave their line boxes connected,
  // including the separators between adjacent unchanged paragraphs.
  const article=active.article
  let cursor=article.firstChild
  function removeUntil(stop:ChildNode|null) {
    while(cursor && cursor!==stop) {
      const remove=cursor
      cursor=cursor.nextSibling
      remove.remove()
    }
  }
  for(const node of Array.from(next.article.childNodes)) {
    const saved=node instanceof HTMLElement && kept.get(node)
    if(saved) {
      removeUntil(saved)
      cursor=saved.nextSibling
    } else if(cursor instanceof Text && node.isEqualNode(cursor)) cursor=cursor.nextSibling
    else article.insertBefore(node,cursor)
  }
  removeUntil(null)
  fresh.targets=to.map(target=>kept.get(target)??target)
  next.article=article
  next.indexed=textSource(article)
  return true
}

// Keep one previous large layout, or two small ones within the same bounds.
// Every switch still reads the file and checks the entire source. Pages with
// images and charts always resolve their resources again on activation.
export function readingPages(main:HTMLElement,toast:(s:string)=>void,refresh:()=>void) {
  const plans=readingCache()
  const previous=new Map<string,Page>()
  let active:Page|undefined
  function discard(page:Page) {
    page.view.dispose()
    page.article.remove()
  }
  function evict(page:Page) {
    previous.delete(page.path)
    discard(page)
  }
  function park(page:Page) {
    for(const old of previous.values()) {
      if(previous.size===1 && old.small && page.small) break
      evict(old)
    }
    page.article.setAttribute('aria-hidden','true')
    previous.set(page.path,page)
  }
  function forget(path?:string) {
    const matches=(name:string)=>path===undefined || name===path || !!path && name.startsWith(path+'/')
    plans.forget(matches)
    if(active && matches(active.path)) {
      active.retain=false
      active.view.reloadImages=undefined
    }
    for(const page of previous.values()) if(matches(page.path)) evict(page)
  }
  function create(file:DocumentData,source:boolean,force:boolean) {
    const article=document.createElement('article')
    if(source || !file.text.trim() || /\.txt$/i.test(file.name)) plans.forget(path=>path===file.path)
    const read=file.path && !source?()=>plans.read(file.path,file.text,force):undefined
    const view=renderDocument(article,file,source,toast,undefined,read)
    enhance(article,refresh)
    const eligible=file.path && !source && !view.hasMedia && longText(file.text)
    const elements=eligible?article.querySelectorAll('*').length:Infinity
    const retain=elements<=40000,small=elements<=1024 && file.text.length<=64*1024
    // The application can rename its current file in place. Remember the
    // actual path and text that produced the layout, independently of it.
    return {article,path:file.path,text:file.text,view,retain,small,indexed:textSource(article)}
  }
  function show(file:DocumentData,source:boolean,mode:PageMode='open') {
    const force=mode!=='open'
    // Finder and the tab bar can both request the already visible file.
    // Leave its selection, folds and line boxes intact on an exact match.
    if(!force && !source && active?.path===file.path && active.text===file.text) {
      if(active.retain) return active
      const loaded=active.view.reloadImages?.()
      if(loaded) {
        active.view={...active.view,loaded}
        return active
      }
    }
    let next:Page|undefined
    const saved=!source && previous.get(file.path)
    if(saved) {
      previous.delete(file.path)
      if(!force && saved.text===file.text) next=saved
      else discard(saved)
    }
    next??=create(file,source,force)
    if(!active) main.replaceChildren()
    else {
      if(main.contains(document.activeElement)) main.focus({preventScroll:true})
      // Refreshes can run while the reader is selecting text in the other pane.
      const selection=window.getSelection()
      if(selection && (main.contains(selection.anchorNode) || main.contains(selection.focusNode)))
        selection.removeAllRanges()
      if(mode==='update' && active.path===file.path && updateParagraphs(active,next)) {
        active.view.dispose()
      } else if(active.retain && (active.path!==file.path || source)) park(active)
      else discard(active)
    }
    if(next.article.isConnected) next.article.removeAttribute('aria-hidden')
    else main.append(next.article)
    active=next
    return next
  }
  function clear() {
    forget()
    if(active) discard(active)
    active=undefined
  }
  return {show,forget,clear}
}
