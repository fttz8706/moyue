import 'katex/dist/katex.min.css'
import './style.css'
import './article.css'
import './motion.css'
import './workspace.css'
import './annotations.css'
import './shelf.css'
import './home.css'
import './columns.css'
import './updates.css'
import './reading-tools.css'
import './backup.css'
import {sectionPicker} from './section-picker'
import {readAloud} from './speech'
import {externalUpdates} from './reload'
import {referenceUpdates} from './reference-updates'
import {changeReview} from './changes'
import type {OwnEdit} from './change-history'
import {relocated} from '../native/paths'
import {nameOf} from './ui'
import {columns} from './columns'
import {homeScreen} from './home'
import {clearPlaces,readingPosition,rememberPlace,rememberReference,savedPlaces,savedReference,type Place} from './places'
import {textSource} from './text-index'
import { library } from './library'
import { annotations } from './marks'
import {feedbackPanel} from './feedback'
import { enhance,unfold,previews,minimap,rememberFolds } from './reading'
import {focusTools,paragraphFocus} from './reading-focus'
import { standalone } from './export'
import {initMotion,relayout,reveal,enterPage} from './motion'
import { mountIcons } from './icons'
import { changeSize, prefs, style, hasPreferences } from './appearance'
import { panels } from './panels'
import { renderDocument, type DocumentView } from './render'
import { initFind } from './find'
import {readingPages,type PageMode} from './pages'
import {readingStep} from './reading-profile'
import { folderPanel } from './folders'
import { outline } from './outline'
import { previewer } from './preview'
import guide from './guide.md?raw'
import type { Command, DocumentData, EditRequest, OpenRequest } from '../native/shared'
import type { Composer } from './editor'

const $ = <T extends HTMLElement = HTMLElement>(selector:string) => document.querySelector<T>(selector)!
const main = $('main')
let article = $('article')
const bridge = window.reader
mountIcons()
columns()
initMotion()
style()
const deck=readingPages(main,toast,()=>{
  marks.paint()
  toc.resize()
  map.redraw()
  if(find.visible()) find.refresh()
})
let page:ReturnType<typeof deck.show>|undefined
const find=initFind(main,()=>article,()=>page!.indexed())
const toc = outline(main)
const passage=paragraphFocus(main)

const preview = previewer()
let file: DocumentData
let view: DocumentView | undefined
let recent:string[] = []
let source = false
let pages:{path:string,place?:Place}[] = []
let cursor = -1
let toastTimer = 0
let opening = 0
let composer:Composer|undefined,startingEditor=false
let readerChanged=false
let comparing:((path:string)=>void)|undefined
const position=readingPosition(main,()=>page,place=>{
  if(!source && file?.path) rememberPlace(file.path,place,recent)
},toast)

const map = minimap(main)
const speech=readAloud(main,()=>article,toast)
const marks = annotations(main,()=>article,()=>page!.indexed(),toast,()=>{workspace.save();home.refresh()},()=>updates.resume(),speech.start)
const review=changeReview(main,position,toc,()=>{
  if(find.visible()) find.close()
  marks.endLink()
},()=>recent,toast)
const picker=sectionPicker(main,()=>view && {article,headings:view.headings,current:toc.current()},(target,at)=>{
  review.stop()
  if(find.visible()) find.close()
  jump(target,true,{at})
  main.focus({preventScroll:true})
})
function markUpdatesStale(stale:boolean) {
  if(file?.path) review.stale(file.path,stale)
  home.refresh()
}
const updates=externalUpdates({
  current:()=>file, blocked:()=>!!composer || startingEditor || find.visible() || marks.linking(),
  inspecting:review.active,
  unavailable(){
    markUpdatesStale(true)
    toast('找不到文件或无法读取',true)
    const warning=toastTimer
    return ()=>{if(toastTimer===warning) toast('')}
  },
  changed:()=>{markUpdatesStale(true);feedback.changed()},
  verified:()=>markUpdatesStale(false),
  replace(next,manual) {
    review.stop()
    const place=position.save()
    file=next
    draw(place||0,'',manual?'refresh':'update')
    home.refresh()
  }
})
const feedback=feedbackPanel({
  active:()=>!home.visible() && !source?file:undefined,open:path=>navigate(path),reload:()=>updates.reload(),
  marks:marks.all,locate:marks.location,relink:marks.relink,edit:marks.edit
})
const workspace = library({
  reference:()=>other,
  feedback:feedback.show,missing:marks.missing,leaveFocus,
  open:path=>navigate(path),compare,toast,forget:deck.forget,marks:marks.all,jump:marks.jump,edit:marks.edit,
  scopes:()=>folders.scopes(),onChange:()=>home.refresh(),empty:closeReader,
  locate(term,nth) {
    if(!find.locate(term,nth) && !source) {
      source=true
      draw(0)
      find.locate(term,nth)
      toast('在 Markdown 原文中定位')
    }
  }
})
const folders = folderPanel((path,right)=>right?compare(path):navigate(path),path=>workspace.star(path,true),workspace.isStar,
  folder=>void write({kind:'new',folder}),async(path,next,history)=>{
    const active=file?.path===path
    if(active) review.stop()
    const atHome=home.visible()
    if(active) position.save()
    if(other===path) {
      referencePosition.save()
      referenceCleared=true
    }
    recent=history
    clearPlaces(path,next)
    review.remove(path,next)
    if(next) marks.rename(path,next)
    if(other===path) {
      if(next) await compare(next)
      else endSplit()
    }
    const fallback=workspace.changePath(path,next)
    const replacement=next || fallback
    pages=pages.map(p=>p.path===path?{path:replacement,place:next?p.place:undefined}:p)
    if(active) {
      await navigate(replacement,{index:cursor,refresh:!!next})
      folders.markCurrent(replacement)
      if(atHome || !replacement) showHome()
    }
    home.refresh()
    toast(next?'已重命名':'已移到废纸篓')
  },async path=>{
    if(home.visible() || file?.path!==path) await navigate(path)
    if(file?.path===path) await command('edit')
  })
async function removeRecent(path?:string) {
  recent=await bridge.remove(path)
  if(!path || other===path) referenceCleared=true
  clearPlaces(path)
  deck.forget(path)
  review.remove(path)
  home.refresh()
}
const home=homeScreen({
  changes:review.notice,
  command,close:closeHome,canReturn:()=>Boolean(view),recent:()=>recent,remove:removeRecent,
  stars:workspace.stars,marks:marks.all,later:workspace.later,star:workspace.star,toggleLater:workspace.toggleLater,
  async restart(path) {
    await navigate(path)
    if(!home.visible() && file?.path===path) main.scrollTop=0
  },
  async open(path,mark) {
    await navigate(path)
    if(mark && file?.path===path) marks.jump(mark)
  }
})
function updateFilename() {
  const focusTitle=$('#focus-title')
  focusTitle.textContent=file.name
  const label=$('#filename span')
  const chars=Array.from(file.name)
  if(chars.length>14) {
    const parts=[chars.slice(0,-7),chars.slice(-7)].map(part=>{
      const bdi=document.createElement('bdi')
      bdi.textContent=part.join('')
      return bdi
    })
    label.replaceChildren(...parts)
  } else label.textContent=file.name
  focusTitle.title=$('#filename').title=file.path || (file.name ? '快速入门' : '')
}
function closeReader() {
  speech.stop()
  picker.close()
  opening++
  review.stop()
  position.save()
  if(find.visible()) find.close()
  leaveFocus()
  endSplit()
  updates.cancel()
  bridge.closeDocument()
  deck.clear()
  page=view=undefined
  file={name:'',path:'',text:'',encoding:'',modified:0}
  source=false
  pages=[]
  cursor=-1
  article=document.createElement('article')
  main.replaceChildren(article)
  position.restore({ratio:0})
  passage.set()
  toc.set(article,[],false,jump)
  map.set(article)
  marks.set('',false)
  review.set('',article)
  folders.markCurrent('')
  updateFilename()
  showHome()
}
function showHome() {
  speech.stop()
  picker.close()
  if(home.visible()) return
  review.stop()
  marks.endLink()
  menu.close()
  if(view) {
    position.save()
    referencePosition.save()
    if(find.visible()) find.close()
    if(referenceFind.visible()) referenceFind.close(false)
    leaveFocus()
  }
  getSelection()?.removeAllRanges()
  $('#selection').hidden=true
  home.show()
}
function closeHome() {
  if(!view || !home.visible()) return
  home.hide()
  main.focus({preventScroll:true})
  toc.resize()
}
previews(()=>view)
const right=$('#compare'), secondary=$('#secondary')
const content=$('#secondary article')
const reference={article:content,indexed:textSource(content)}
const referenceFind=initFind(secondary,()=>content,reference.indexed,true)
let referenceFile:DocumentData|undefined
let paired:DocumentView|undefined,other='',pairId=0,referenceCleared=false
const referencePosition=readingPosition(secondary,()=>paired?reference:undefined,place=>{
  if(other && !referenceCleared) rememberReference(other,place)
},toast)
const rightUpdates=referenceUpdates(()=>referenceFile,next=>{
  const place=referencePosition.save()
  const folds=paired && rememberFolds(content,paired.headings)
  showReference(next,place??{ratio:0},folds)
})
const inReference=()=>!!paired && !home.visible() && right.offsetWidth>0 &&
  (right.contains(document.activeElement) || document.activeElement===document.body && content.contains(getSelection()?.anchorNode??null))
$('#find-reference').onclick=()=>referenceFind.command('find')
function showReference(data:DocumentData,place:Place,folds?:ReturnType<typeof rememberFolds>) {
  paired?.dispose()
  referenceFile=data
  paired=renderDocument(content,data,false,toast)
  enhance(content,paired.headings,()=>{if(referenceFind.visible()) referenceFind.refresh()})
  folds?.(content,paired.headings)
  referencePosition.restore(place,true)
  if(referenceFind.visible()) referenceFind.refresh()
}
function beforeLayout() {
  position.beforeLayout()
  referencePosition.beforeLayout()
}
function endSplit(){
  pairId++
  const hadReference=!!other
  rightUpdates.cancel()
  bridge.closeReference()
  referenceFind.close(false)
  if(right.contains(document.activeElement)) main.focus({preventScroll:true})
  position.beforeLayout()
  referencePosition.save()
  paired?.dispose()
  paired=undefined
  referenceFile=undefined
  other=''
  referencePosition.restore({ratio:0})
  content.replaceChildren()
  right.hidden=true
  document.body.classList.remove('split')
  $('header [data-action=split]').ariaPressed='false'
  localStorage.removeItem('compare')
  if(hadReference) workspace.referenceChanged()
}
function referenceAnchor(href:string) {
  const target=anchorTarget(paired,href)
  if(href==='#') secondary.scrollTop=0
  else if(target) {
    expandTarget(target)
    secondary.scrollTop+=target.getBoundingClientRect().top-secondary.getBoundingClientRect().top-30
  } else return toast('未找到链接指向的章节')
  referencePosition.save()
}
async function compare(path:string,link?:string,place?:Place) {
  if(!view) return navigate(path)
  const request=++pairId
  const data=await bridge.openReference(path,link)
  if(request!==pairId || !data) return
  if('error' in data) return toast(data.error)
  closeHome()
  leaveFocus()
  referencePosition.save()
  rightUpdates.cancel()
  if(other!==data.path) referenceFind.close(false)
  other=path=data.path
  referenceCleared=false
  localStorage.setItem('compare',path)
  workspace.referenceChanged()
  position.beforeLayout()
  if(right.hidden) relayout(article,()=>{right.hidden=false;document.body.classList.add('split')})
  $('header [data-action=split]').ariaPressed='true'
  const hash=link?.match(/#.*/)?.[0]
  showReference(data,hash?{ratio:0}:place??savedReference(path)??{ratio:0})
  if(hash) referenceAnchor(hash)
  reveal(content,[{opacity:0,translate:'12px 0'},{opacity:1,translate:'none'}])
}
$('#compare-name').onclick=()=>workspace.show('quick',true)
$('#swap').onclick=async()=>{
  if(!file.path) return toast('打开本地文件后可交换')
  review.stop()
  const path=file.path,incoming=other,request=pairId
  const prev=position.save(),next=referencePosition.save()
  const leftSearch=find.state(),rightSearch=referenceFind.state()
  await navigate(incoming,{place:next})
  if(request!==pairId || file.path!==incoming) return
  await compare(path,undefined,prev)
  if(file.path===incoming && other===path && request+1===pairId) {
    find.restore(rightSearch)
    referenceFind.restore(leftSearch)
  }
}
secondary.onclick=e=>{
  const target=e.target as HTMLElement
  const a=target.closest('a')
  if(a) {
    e.preventDefault()
    const href=a.getAttribute('href')||''
    if(href.startsWith('#')) referenceAnchor(href)
    else if(/^https?:|^mailto:/i.test(href)) void bridge.external(href)
    else if(href) void compare(other,href)
  } else if(target instanceof HTMLImageElement && target.naturalWidth) preview(target)
}
function toast(text:string,reselect=false) {
  const el = $('#toast')
  clearTimeout(toastTimer)
  el.textContent = text
  if(reselect) {
    const button=document.createElement('button')
    button.textContent='重新选择'
    button.onclick=()=>{toast('');void command('open')}
    el.append(button)
  }
  el.hidden = !text
  toastTimer = window.setTimeout(() => el.hidden=true,reselect?8000:2600)
}

const menu = panels({
  command, file:() => file, source:()=>source, recent:()=>recent,beforeLayout,
  open:path => void navigate(path),remove:removeRecent,later:path=>workspace.later().includes(path),
  changed(){
    if(!prefs.remember) referenceCleared=true
    review.settings()
    home.refresh()
  }
})

function updateNavigation() {
  $<HTMLButtonElement>('[data-action=back]').disabled = cursor<=0
  $<HTMLButtonElement>('[data-action=forward]').disabled = cursor>=pages.length-1
}
// A destination within the same file needs its own return point. Ordinary
// scrolling updates the current visit and never grows the history stack.
function visit(path:string,departure?:Place) {
  if(pages[cursor]) pages[cursor].place=departure
  pages=pages.slice(0,cursor+1).concat({path}).slice(-100)
  cursor=pages.length-1
  updateNavigation()
}
async function travel(to:number) {
  review.stop()
  const entry=pages[to]
  if(!entry) return
  if(entry.path!==file.path || source) return navigate(entry.path,{index:to})
  const place=entry.place
  pages[cursor].place=position.save()
  cursor=to
  updateNavigation()
  position.restore(place||{ratio:0})
}
function expandTarget(el:HTMLElement) {
  unfold(el)
  for (let p = el.parentElement?.closest('details'); p; p=p.parentElement?.closest('details')) p.open=true
}
function jump(el:HTMLElement,smooth=true,section?:{at?:Range}) {
  if(smooth) visit(file.path,position.save())
  expandTarget(el)
  if(section) el.querySelector<HTMLButtonElement>(':scope > .section-toggle[aria-expanded=false]')?.click()
  const top = (section?.at??el).getBoundingClientRect().top-main.getBoundingClientRect().top+main.scrollTop
  main.scrollTo({top:el===view?.headings[0]?.element && top < 90 ? 0 : Math.max(0,top-30),
    behavior:smooth && !matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth':'instant'})
}
function anchorTarget(view:DocumentView|undefined,href:string) {
  try {
    const key = decodeURIComponent(href.slice(1))
    return view?.anchors.get(key) || view?.anchors.get(key.toLowerCase()) ||
      view?.anchors.get(key.toLowerCase().replaceAll(' ','-'))
  } catch { /* malformed URL */ }
}
function anchor(href:string, smooth = true) {
  if (href === '#') {if(smooth) visit(file.path,position.save());main.scrollTop=0;return}
  const target=anchorTarget(view,href)
  if(target) jump(target,smooth)
  else toast('未找到链接指向的章节')
}
function draw(place:Place|number,hash='',mode:PageMode='open',edit?:OwnEdit) {
  speech.stop()
  picker.close()
  const refresh=mode!=='open'
  const point=typeof place==='number'?{ratio:place}:place
  const restoreFocus=refresh?toc.rememberFocus():undefined
  const folds=refresh && view?rememberFolds(article,view.headings):undefined
  if(!refresh) document.querySelector<HTMLDialogElement>('dialog[open]')?.close()
  workspace.activate(file.path)
  try {page=deck.show(file,source,mode)}
  catch {
    source = true
    page=deck.show(file,true)
    toast('排版失败，已显示原始文本')
  }
  article=page.article
  const current=view=page.view
  folds?.(article,current.headings)
  marks.set(file.path,!source,view.headings)
  updateFilename()
  $('#count').textContent = view.words.toLocaleString('zh-CN')+' 字'
  updateNavigation()
  $('[data-menu=more]').classList.toggle('code-mode',source)
  if(readingStep) {
    readingStep('prepare')
    void main.scrollHeight
    readingStep('layout')
  }
  position.restore(point,!!file.path && !source && !hash)
  readingStep?.('restore')
  passage.set(source?undefined:article)
  toc.set(article,view.headings,source || /\.txt$/i.test(file.name),jump,refresh,view.words)
  review.set(file.path,article,view,edit)
  restoreFocus?.()
  map.set(article,refresh,current.photos?.images)
  readingStep?.('navigation')
  if (find.visible()) find.search()
  const initial = main.scrollTop
  void current.loaded.then(() => {
    if (current !== view) return
    if (Math.abs(main.scrollTop-initial)<2) {
      if (hash) anchor(hash,false)
      else if (current.hasMedia && point.ratio) position.restore(point)
    }
    if(current.hasMedia) {toc.resize();map.mediaLoaded();marks.paint();review.highlight()}
  })
}

const normalized=(text:string)=>text.replace(/\r\n?/g,'\n')
type Destination={index?:number,refresh?:boolean,hash?:string,place?:Place,written?:{text:string,clean:boolean}}
async function navigate(target:string | OpenRequest | File,{index,refresh=false,hash='',written,place}:Destination={}):Promise<void> {
  if(startingEditor || composer && (refresh || !await composer.finish())) return
  let request:OpenRequest | File = typeof target === 'string'
    ? (target ? {kind:'path',path:target} : {kind:'guide'}) : target
  const id = ++opening
  const pending=marks.deferOpen(request instanceof File?request.name:'path' in request?request.path:'')
  if(pending) {
    const next=await pending
    if(id!==opening) return
    if(!(request instanceof File) && 'path' in request) request={...request,path:next}
  }
  const result = await (request instanceof File ? bridge.drop(request) : bridge.open(request))
  if (id !== opening || !result) return
  if ('error' in result) {
    if(!(request instanceof File) && request.kind==='path') {
      review.stale(request.path)
      home.refresh()
    }
    if (!file) showHome()
    toast(result.error,true)
    return
  }
  if ('folders' in result) {
    if (!file) showHome()
    menu.close()
    if (find.visible()) find.close()
    leaveFocus()
    if (!prefs.sidebar) { prefs.sidebar=true; relayout(article,style) }
    toast('')
    folders.add(result.folders)
    return
  }
  // A slow read may have started before the note was opened. When the
  // reader finishes, read the chosen path again in case it changed meanwhile.
  if(marks.editing()) return navigate(result.file.path,{index,refresh,hash,written,place})
  if (!refresh) home.hide()
  review.stop()
  const previous = position.save()
  if (!refresh) {
    toast('')
    menu.close()
    find.close()
    source = false
  }
  updates.cancel()
  file = result.file
  if (!file.path) file.text = guide
  recent = result.recent
  if (!refresh) folders.markCurrent(file.path)
  if(index!==undefined) {
    if(!refresh && pages[cursor]) pages[cursor].place=previous
    cursor=index
  } else if(pages[cursor]?.path!==file.path || hash) visit(file.path,previous)
  const saved=refresh ? previous : index!==undefined ? pages[index]?.place :
    file.path && prefs.remember && !hash ? savedPlaces()[file.path] : undefined
  const own=written && normalized(file.text)===written.text ? (written.clean?'clean':'mixed'):undefined
  const previousArticle=article
  draw(place??saved??0,hash,refresh?'refresh':'open',own)
  if(own && review.count(file.path)) toast('本轮更新也包含你保存的修改')
  if(refresh) home.refresh()
  if (!refresh && article!==previousArticle) enterPage(article)
}

async function write(request:EditRequest) {
  if(startingEditor || composer || document.querySelector('dialog[open]')) return
  speech.stop()
  picker.close()
  startingEditor=true
  review.stop()
  marks.endLink()
  menu.close()
  if(find.visible()) find.close()
  if(referenceFind.visible()) referenceFind.close(false)
  leaveFocus()
  if(view) position.save()
  $('#selection').hidden=true
  $('#excerpt').hidden=true
  try {
    const {createComposer}=await import('./editor')
    const session=await bridge.beginEdit(request)
    if(!session) return
    if('error' in session) {toast(session.error);return}
    // A late watch notification for an already loaded save is harmless.
    // Use the bytes decoded by the editor to verify what we started from.
    const clean=request.kind==='edit' && file?.path===session.path &&
      normalized(file.text)===normalized(session.text)
    const app=$('#app')
    app.inert=true
    document.body.classList.add('writing')
    try {
      composer=createComposer(session,{
        toast,command,
        position:request.kind==='edit'?position.ratio():0,
        async close(path,exit,written) {
          composer=undefined
          app.inert=false
          document.body.classList.remove('writing')
          if(exit) return
          const refreshReader=readerChanged && prefs.refresh && file?.path
          readerChanged=false
          if(path) {
            const refresh=path===file?.path && !home.visible()
            if(refresh) source=false
            const saved=written!==undefined && path===session.path?{text:written,clean}:undefined
            await navigate(path,{index:refresh?cursor:undefined,refresh,written:saved})
            if(path!==session.path && file?.path===path) folders.showCreated(path)
            if(other===path && !right.hidden) await compare(path)
          } else if(refreshReader) await navigate(refreshReader,{index:cursor,refresh:true})
          if(home.visible()) $('#home').focus({preventScroll:true})
          else main.focus({preventScroll:true})
        }
      })
    } catch(error) {
      app.inert=false
      document.body.classList.remove('writing')
      $('#writing')?.remove()
      await bridge.endEdit(session.id,undefined,true)
      throw error
    }
  } catch {toast('无法启动编辑器，文档未改动，请重新打开墨阅')}
  finally {startingEditor=false;updates.resume()}
}

const setFocusTools=focusTools(main)
function focus(on:boolean) {
  if(on) review.stop()
  if(on) referencePosition.save()
  beforeLayout()
  relayout(article,()=>document.body.classList.toggle('focused',on))
  main.focus({preventScroll:true})
  setFocusTools(on)
}
function leaveFocus() {
  if(document.body.classList.contains('focused')) focus(false)
}
async function command(cmd:Command) {
  if(startingEditor) return
  if(composer) {
    if(['new','open','folder','guide','home'].includes(cmd)) {
      if(!await composer.finish()) return
    } else {await composer.command(cmd);return}
  }
  const modal=document.querySelector<HTMLDialogElement>('dialog[open]')
  if(modal) {if(cmd==='closeTab')modal.close();return}
  if(cmd==='new') return write({kind:'new'})
  if(cmd==='edit') {
    if(home.visible() || !file?.path || /\.txt$/i.test(file.path)) return toast('请先打开要编辑的 Markdown 文件')
    return write({kind:'edit',path:file.path})
  }
  if(cmd==='home') {if(home.visible()) closeHome();else showHome();return}
  if(home.visible()) {
    if(cmd==='back'||cmd==='closeTab') {
      if(view) closeHome()
      else if(cmd==='closeTab') window.close()
      return
    }
    if(cmd==='top') {$('#home .home-scroll').scrollTop=0;return}
    if(cmd==='find') cmd='quick'
    if(!['appearance','recent','settings','quick','global','notes','stars','folder','open','guide','sidebar','reopen','backup'].includes(cmd)) return
  } else if(!file) return
  if (cmd === 'appearance' || cmd === 'recent' || cmd === 'settings') {
    if (find.visible()) find.close()
    menu.show(cmd)
    return
  }
  if (cmd !== 'reload') menu.close()
  switch (cmd) {
    case 'diff':{
      if(!file.path) return toast('请先打开一份本地文档')
      const first=file,second=referenceFile
      const result=second??await bridge.readComparison().catch(()=>({error:'无法读取对比文档'}))
      if(!result) return
      if('error' in result) return toast(result.error)
      const {documentDiff}=await import('./document-diff')
      if(file!==first || referenceFile!==second || home.visible() || composer || startingEditor ||
          document.querySelector('dialog[open]')) return
      const pending={main:!$('#external-update').hidden,reference:!!second && rightUpdates.pending()}
      comparing=documentDiff(first,result,pending,()=>{comparing=undefined})
      break
    }
    case 'backup':{
      const {backupDialog}=await import('./backup-dialog')
      if(composer || startingEditor || document.querySelector('dialog[open]')) return
      position.flush()
      referencePosition.flush()
      backupDialog({
        marks:marks.all,toast,
        capture(){position.save();referencePosition.save()},
        restored(records,prior) {
          if(file?.path && !source && records.places[file.path] && records.places[file.path]!==prior.places[file.path]) {
            review.stop()
            position.restore(records.places[file.path],true)
          }
          if(other && records.referencePlaces[other] && records.referencePlaces[other]!==prior.referencePlaces[other]) {
            referenceCleared=false
            referencePosition.restore(records.referencePlaces[other],true)
          }
          marks.restored(records.annotations)
        }
      })
      break
    }
    case 'quick': case 'global':case 'notes':case 'stars':workspace.show(cmd);break
    case 'star': workspace.star(file.path);break
    case 'later': if(file.path)workspace.toggleLater(file.path);else toast('请先打开本地文档');break
    case 'reopen': await workspace.reopen();break
    case 'bookmark':marks.bookmark();break
    case 'readAloud':speech.start();break
    case 'split':
      leaveFocus()
      if(right.hidden) workspace.show('quick',true)
      else relayout(article,endSplit)
      break
    case 'closeTab': if(!$('#tabs').childElementCount) closeReader();else await workspace.close();break
    case 'editor':case 'export':menu.show(cmd);break
    case 'VSCode':case 'TextEdit':case 'Cursor':case 'Typora':
      if(!await bridge.editor(cmd)) toast('无法打开，请检查是否已安装该编辑器')
      break
    case 'share':bridge.share();break
    case 'html':case 'png':{
      const snapshot=view
      if(!snapshot)return
      try{
        await snapshot.loaded
        if(view!==snapshot)return
        const html=await standalone(article,snapshot,file.name)
        if(view!==snapshot)return
        const result=await bridge.exportPage(cmd,html)
        if(result) toast(result)
      }catch{toast('导出失败，请重试')}
      break
    }
    case 'folder': await navigate({kind:'folder'}); break
    case 'open': await navigate({kind:'picker'}); break
    case 'guide': await navigate('');break
    case 'reload': if(inReference()) await rightUpdates.reload();else if (file.path) await updates.reload(); break
    case 'back': await travel(cursor-1); break
    case 'forward': await travel(cursor+1); break
    case 'source': review.stop();source=!source; draw(position.ratio());break
    case 'sidebar':
      leaveFocus()
      beforeLayout()
      prefs.sidebar=!prefs.sidebar
      relayout(article,style)
      break
    case 'focus': focus(!document.body.classList.contains('focused'));break
    case 'find': case 'prev': case 'next': (inReference()?referenceFind:find).command(cmd);break
    case 'resetSize':case 'larger':case 'smaller':
      beforeLayout()
      toast('字号 '+changeSize(cmd==='resetSize'?0:cmd==='larger'?1:-1)+' px')
      break
    case 'top': main.scrollTo({top:0,behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'}); break
    case 'reveal': if (file.path) bridge.reveal();break
    case 'copyPath': toast(await bridge.write(file.path)?'路径已复制':'复制失败，请重试');break
    case 'copyText': toast(await bridge.write(file.text)?'原文已复制':'复制失败，请重试');break
    case 'print':case 'pdf': {
      const snapshot = view
      await snapshot?.loaded
      await document.fonts.ready
      if (snapshot !== view) return
      const message = await bridge.output(cmd==='pdf')
      if (message) toast(message)
      break
    }
  }
}

main.addEventListener('click',async e => {
  const target = e.target as Element
  const link = target.closest('a')
  if (!link) {
    if (target instanceof HTMLImageElement && target.naturalWidth) preview(target)
    return
  }
  e.preventDefault()
  const href = link.getAttribute('href')
  if (!href) return
  if (href.startsWith('#')) anchor(href)
  else if (/^(?:https?:\/\/|mailto:)/i.test(href)) {
    if (!await bridge.external(href)) toast('无法打开此链接')
  } else {
    const offset = href.indexOf('#')
    await navigate({kind:'link',path:href},{hash:offset>=0?href.slice(offset):''})
  }
})
main.onauxclick = e => e.preventDefault()
document.addEventListener('click',e => {
  if(composer || startingEditor) return
  const button = (e.target as Element).closest<HTMLElement>('[data-action],[data-menu]')
  if (!button || article.contains(button)) return
  if (button.dataset.action) void command(button.dataset.action as Command)
  if (button.dataset.menu) {
    if (find.visible()) find.close()
    menu.show(button.dataset.menu)
  }
})
const shortcuts: Record<string,Command> = {
  n:'new',e:'edit',
  'shift+h':'home','shift+l':'later','shift+t':'reopen',
  k:'quick','shift+k':'global','shift+m':'notes',d:'bookmark',w:'closeTab',o:'open', 'shift+o':'recent', f:'find', g:'next', 'shift+g':'prev', 'shift+f':'focus',
  '/':'source', '\\':'sidebar', t:'appearance', ',':'settings', p:'print', 'shift+e':'pdf',
  '[':'back', ']':'forward', r:'reload', 'shift+r':'reveal', '=':'larger', '+':'larger',
  'shift++':'larger', '-':'smaller','0':'resetSize', arrowup:'top'
}
// One stop per visible reading region. A document can have thousands of
// links and heading buttons. Keep normal Tab traversal within each region.
function cycleRegion(backward:boolean) {
  const regions=[
    ['main'],['#speech','button[aria-label]'],['#adjacent','button'],
    ['#compare','#secondary'],['#outline-panel'],
    ['footer','#external-update button, #changes button, #progress-nav'],
    ['#sidebar','.quick'],['header','#filename'],['#focus-tools','button'],
    ['#tabs','[aria-current] button']
  ]
  const active=document.activeElement
  const from=Math.max(0,regions.findIndex(([root])=>$(root).contains(active)))
  for(let i=1;i<=regions.length;i++) {
    const [root,selector]=regions[(from+(backward?-i:i)+regions.length)%regions.length]
    const region=$(root)
    if(!region.offsetWidth) continue
    if(root==='#outline-panel') toc.focusCurrent()
    else {
      const target=selector?[...region.querySelectorAll<HTMLElement>(selector)].find(el=>el.offsetWidth && !el.matches(':disabled')):region
      target?.focus({preventScroll:true})
    }
    if(region.contains(document.activeElement)) return
  }
}
// Opening a file focuses main programmatically. Reserve the region outline
// for explicit keyboard navigation, until reading or pointing resumes.
const showRegionFocus=(show:boolean)=>document.body.classList.toggle('region-focus',show)
document.addEventListener('pointerdown',()=>showRegionFocus(false),true)
document.addEventListener('keydown',e => {
  if(composer || startingEditor) return
  if (e.defaultPrevented || e.isComposing || document.querySelector('dialog[open],:popover-open')) return
  showRegionFocus(e.key==='Tab' || e.key==='F6')
  if(e.key==='F6' && !e.metaKey && !e.altKey && !e.ctrlKey && !home.visible() && !menu.visible() && (!find.visible() || !!paired)) {
    e.preventDefault()
    cycleRegion(e.shiftKey)
    return
  }
  if(e.key==='Escape' && !$('#selection').hidden) {
    if($('#selection').contains(document.activeElement)) main.focus({preventScroll:true})
    $('#selection').hidden=true
    return
  }
  if(e.ctrlKey && e.key==='Tab'){e.preventDefault();workspace.cycle(e.shiftKey?-1:1);return}
  if(e.ctrlKey && !e.metaKey && navigator.platform.startsWith('Mac')) return
  if((e.metaKey||e.ctrlKey)&&e.altKey&&e.code==='KeyS'){e.preventDefault();void command('split');return}
  if(secondary.contains(e.target as Node) && !e.metaKey && !e.ctrlKey && e.key!=='Escape') return
  if (e.key === 'Escape') {
    if (menu.visible()) menu.close()
    else if (referenceFind.visible() && inReference()) referenceFind.close()
    else if (find.visible()) find.close()
    else if (referenceFind.visible() && right.offsetWidth) referenceFind.close()
    else if(marks.linking()) marks.endLink()
    else if(speech.active()) speech.stop()
    else if(review.active()) review.stop()
    else if(home.visible()) closeHome()
    else if(document.body.classList.contains('focused')) focus(false)
    else if(!right.hidden) relayout(article,endSplit)
  }
  if ((e.metaKey || e.ctrlKey) && e.altKey && e.code === 'KeyO') {
    e.preventDefault()
    void command('folder')
    return
  }
  if ((e.metaKey || e.ctrlKey) && !e.altKey) {
    const key = (e.shiftKey ? 'shift+' : '') + e.key.toLowerCase()
    if (Object.hasOwn(shortcuts,key)) {
      e.preventDefault()
      void command(shortcuts[key])
      return
    }
  }
  if(home.visible()) return
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase()==='a' && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault()
    window.getSelection()?.selectAllChildren(secondary.contains(e.target as Node)?secondary.firstElementChild!:article)
  }
  if (['PageDown','PageUp','ArrowUp','ArrowDown','Home','End',' '].includes(e.key) &&
      !e.ctrlKey && !e.metaKey && !e.altKey && !menu.visible() &&
      !(e.target instanceof HTMLInputElement) && !(e.key===' ' && (e.target as Element).closest('button'))) {
    main.focus({preventScroll:true})
  }
})
let wheel=0,zoom=0,reset=0
function gesture(e:WheelEvent) {
  if(!prefs.gestures) return
  const pinch=e.ctrlKey || e.metaKey
  // Ordinary vertical scrolling needs no gesture timer or layout work.
  if(!pinch && (e.currentTarget===secondary || Math.abs(e.deltaX)<=Math.abs(e.deltaY)*2 ||
    (e.target as Element).closest('.table-scroll,pre,.katex-block'))) return
  clearTimeout(reset)
  reset=window.setTimeout(()=>{wheel=zoom=0},230)
  if(pinch){
    e.preventDefault()
    zoom+=e.deltaY
    if(Math.abs(zoom)>7){beforeLayout();changeSize(zoom<0?1:-1);zoom=0}
  } else {
    wheel+=e.deltaX
    if(Math.abs(wheel)>125){void command(wheel<0?'back':'forward');wheel=NaN}
  }
}
main.addEventListener('wheel',gesture,{passive:false})
secondary.addEventListener('wheel',gesture,{passive:false})
const drop = $('#drop')
document.addEventListener('dragover',e => {
  if(composer || startingEditor) {
    if(e.dataTransfer?.types.includes('Files')) {e.preventDefault();e.dataTransfer.dropEffect='none'}
    return
  }
  e.preventDefault()
  if (e.dataTransfer?.types.includes('Files')) {
    if (drop.hidden) toast('')
    drop.hidden = false
    e.dataTransfer.dropEffect='copy'
  }
})
document.addEventListener('dragleave',e => { if (!e.relatedTarget) drop.hidden=true })
document.addEventListener('drop',async e => {
  e.preventDefault()
  drop.hidden=true
  if(composer || startingEditor) return
  if (!e.dataTransfer) return
  const directories = [...e.dataTransfer.items].filter(item=>item.webkitGetAsEntry()?.isDirectory)
    .map(item=>item.getAsFile()).filter((file):file is File=>!!file)
  if (directories.length) {
    for (const folder of directories) await navigate(folder)
  } else if (e.dataTransfer.files.length) await navigate(e.dataTransfer.files[0])
})

function renamed(path:string,next:string,history:string[]) {
  const move=relocated(path,next)
  recent=history
  feedback.changed()
  for(const visit of pages) visit.path=move(visit.path)
  clearPlaces(path,next)
  review.remove(path,next)
  review.rename(move)
  marks.rename(path,next)
  if(file?.path && move(file.path)!==file.path) {
    file.path=move(file.path)
    file.name=nameOf(file.path)
    updateFilename()
  }
  if(other && referenceFile) {
    other=referenceFile.path=move(other)
    referenceFile.name=nameOf(other)
  }
  const pair=localStorage.getItem('compare')
  if(pair) localStorage.setItem('compare',move(pair))
  composer?.relocate(move)
  folders.rename(path,next)
  workspace.changePath(path,next)
  home.refresh()
}

let queued:Command | undefined
bridge.onAction(action => {
  if ('path' in action) void navigate(action.path)
  else if ('renamed' in action) {
    comparing?.(action.renamed)
    renamed(action.renamed,action.next,action.recent)
  }
  else if ('folderChanged' in action) folders.changed(action.folderChanged,action.structure)
  else if ('referenceChanged' in action) {
    comparing?.(action.referenceChanged)
    if(other===action.referenceChanged) rightUpdates.changed()
  }
  else if ('changed' in action) {
    comparing?.(action.changed)
    if(composer) {
      if(file?.path===action.changed) readerChanged=true
      void composer.changed(action.changed)
    }
    else if (file?.path === action.changed) {
      speech.stop()
      updates.changed()
    }
  } else if (file || home.visible()) void command(action.command)
  else queued = action.command
})
folders.restore().then(()=>bridge.start(prefs.restore)).then(async start => {
  recent=start.recent
  review.restore()
  if(!hasPreferences && start.explicit && !folders.scopes().length) {
    prefs.sidebar=false
    style()
  }
  if(start.path===null || !start.explicit && localStorage.getItem('moyue.home')==='1') showHome()
  else await navigate(start.path)
  const pair=localStorage.getItem('compare')
  if(prefs.restore && pair && !home.visible()) await compare(pair)
  else if(!prefs.restore) localStorage.removeItem('compare')
  if(start.recovery) await write({kind:'recover'})
  if (queued) void command(queued)
  bridge.mounted()
})
