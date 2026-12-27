import {t,locale} from '../../shared/i18n'
import {savePreference} from '../preferences'
import {editorSpelling} from './spelling'
import './style.css'
import {EditorState, type TransactionSpec} from '@codemirror/state'
import {EditorView, keymap, placeholder} from '@codemirror/view'
import {defaultKeymap,history,historyKeymap,isolateHistory,indentLess,indentMore,indentWithTab,redo,undo} from '@codemirror/commands'
import {HighlightStyle,indentUnit,syntaxHighlighting} from '@codemirror/language'
import {markdown,deleteMarkupBackward,insertNewlineContinueMarkupCommand} from '@codemirror/lang-markdown'
import {GFM} from '@lezer/markdown'
import {tags} from '@lezer/highlight'
import {appearance,changeSize} from '../appearance'
import {editorCounts} from './counts'
import {icon,mountIcons} from '../icons'
import {control,el} from '../ui'
import {dismissPopup,linkDialog,popup,tableDialog} from './dialog'
import {checkTasks,format,makeLink,makeTable} from './format'
import {dismissFind,findExtension,showFind} from './search'
import {liveLimit,livePreview,type Layout} from './preview'
import {editSession,type Hooks} from './session'
import {toolBar,type Tool} from './toolbar'
import type {Command,EditStart} from '../../native/shared'

export type Composer=ReturnType<typeof createComposer>

const colors=HighlightStyle.define([
  {tag:tags.heading,class:'md-heading'},
  {tag:tags.heading1,class:'md-h1'},
  {tag:tags.heading2,class:'md-h2'},
  {tag:tags.strong,class:'md-strong'},
  {tag:tags.emphasis,class:'md-em'},
  {tag:tags.strikethrough,class:'md-strike'},
  {tag:tags.quote,class:'md-quote'},
  {tag:[tags.processingInstruction,tags.contentSeparator,tags.meta],class:'md-symbol'},
  {tag:[tags.link,tags.url],class:'md-url'},
  {tag:tags.monospace,class:'md-code'},
  {tag:tags.comment,class:'md-comment'}
])
const commands:Record<string,Command>={
  Comma:'settings',KeyN:'new',KeyE:'edit',KeyO:'open',KeyW:'closeTab',KeyS:'save','shift-KeyS':'saveAs',
  KeyF:'find','alt-KeyF':'replace',KeyG:'next','shift-KeyG':'prev',KeyZ:'undo','shift-KeyZ':'redo',
  KeyY:'redo','alt-KeyS':'split',Equal:'larger','shift-Equal':'larger',Minus:'smaller',Digit0:'resetSize',
  'shift-KeyW':'closeWindow'
}
const tools:Record<string,Tool>={
  KeyB:'bold',KeyI:'italic',KeyK:'link','shift-KeyX':'strike','shift-Period':'quote',
  'shift-Digit8':'bullet','shift-Digit7':'ordered','shift-Digit9':'task','alt-Digit0':0,
  Digit1:1,Digit2:2,Digit3:3,Digit4:4,Digit5:5,Digit6:6,'shift-KeyC':'code','alt-KeyC':'fence'
}

export function createComposer(start:EditStart,hooks:Hooks) {
  const lifetime=new AbortController()
  const {signal}=lifetime
  const root=el('section')
  root.id='writing'
  root.ariaLabel=t('Markdown 编辑器')
  const top=el('div','','edit-top drag')
  const back=control('ChevronLeft',t('结束编辑  ⌘E'),()=>void session.finish(),17)
  back.id='edit-done'
  back.append(t('返回阅读'))
  const name=el('div','','edit-title')
  name.append(icon('FileText',16))
  if(start.path) name.append(el('bdi','','edit-name'))
  else {
    const input=el('input','','edit-name')
    input.ariaLabel=t('文件名')
    input.placeholder=t('未命名')
    input.title=t('输入文件名，保存时自动添加 .md')
    input.maxLength=255
    input.autocomplete='off'
    input.spellcheck=false
    input.value=start.draftName||''
    input.onkeydown=event=>{
      if(event.isComposing || event.keyCode===229 || event.key!=='Enter') return
      event.preventDefault()
      focus()
    }
    name.append(input)
  }
  const status=el('span','','edit-state')
  status.role='status'
  name.append(status)
  const group=el('div','','edit-modes')
  group.role='group'
  group.ariaLabel=t('显示方式')
  const modes=new Map<Layout,HTMLButtonElement>()
  for(const [id,glyph,text] of [['source','Pencil',t('编辑')],['both','Columns2',t('分栏')],['preview','Eye',t('预览')]] as const) {
    const button=control(glyph,text,()=>setMode(id),15)
    button.append(el('span',text))
    button.dataset.layout=id
    group.append(button)
    modes.set(id,button)
  }
  const aa=el('button','Aa','aa')
  aa.ariaLabel=t('字体与显示')
  aa.title=aa.ariaLabel
  popup(root,aa,'edit-appearance',()=>{
    const panel=el('div','','appearance')
    appearance(panel)
    mountIcons(panel)
    panel.addEventListener('click',()=>{view.requestMeasure();preview.relayout()})
    return panel
  })
  const save=el('button',t('保存'),'write-primary')
  save.id='edit-save'
  save.title=t('保存  ⌘S')
  save.onclick=()=>void session.save()
  const more=control('ChevronDown',t('更多保存选项'),()=>{},14)
  more.id='edit-save-more'
  popup(root,more,'edit-save-menu',()=>{
    const panel=el('div')
    const copy=el('button',t('另存为…'))
    copy.id='edit-copy'
    copy.append(el('kbd','⇧⌘S'))
    copy.onclick=()=>{dismissPopup(root);void session.save(true)}
    panel.append(copy)
    return panel
  },true)
  const saveGroup=el('div','','edit-save-group')
  saveGroup.append(save,more)
  top.append(back,el('i','','divider'),name,group,aa,saveGroup)
  const toolbar=toolBar(root,tool=>void run(tool))
  const notice=el('div','','edit-notice')
  notice.role='alert'
  notice.hidden=true
  const panes=el('div','','edit-panes')
  const source=el('div','','edit-source')
  source.lang='und'
  const pane=el('div','','edit-preview')
  pane.ariaLabel=t('Markdown 预览')
  pane.tabIndex=0
  panes.append(source,pane)
  const footer=el('div','','edit-footer')
  const location=el('span'),stats=el('button','','word-count')
  footer.append(location,stats,el('span','','edit-hint'),el('span','','edit-encoding'))
  root.append(top,toolbar.bar,notice,panes,footer)
  document.body.append(root)

  const wide=matchMedia('(min-width: 900px)')
  const savedMode=localStorage.getItem('moyue.editor-layout')
  let preferred:Layout=savedMode==='source' || start.text.length>liveLimit ||
    (!savedMode && !start.text)?'source':'both'
  let layout:Layout=preferred
  let session:ReturnType<typeof editSession>
  let preview:ReturnType<typeof livePreview>
  let picking=false
  let counts:ReturnType<typeof editorCounts>
  function position(state:EditorState) {
    const range=state.selection.main
    const line=state.doc.lineAt(range.head)
    const col=range.head-line.from
    const length=col<20000?Array.from(state.doc.sliceString(line.from,range.head)).length:col
    location.textContent=t('行 ')+line.number+t('，列 ')+(length+1)
    toolbar.refresh(state)
  }

  let initial=start.recovered?start.cursor:Math.floor(start.text.length*(hooks.position||0))
  // A reading progress ratio can land inside an emoji or surrogate pair.
  if(initial>0 && /[\uDC00-\uDFFF]/.test(start.text.charAt(initial))) initial--
  const spelling=editorSpelling(locale.textServices && start.text.length<=1000000)
  const view=new EditorView({
    parent:source,
    state:EditorState.create({
      doc:start.text,selection:{anchor:Math.min(start.text.length,initial)},
      extensions:[
        EditorView.lineWrapping,EditorState.tabSize.of(2),indentUnit.of('  '),
        spelling.extension(locale.spellcheck),
        EditorView.contentAttributes.of({'aria-label':t('Markdown 原文'),
          autocapitalize:'off',autocorrect:'off','aria-multiline':'true'}),
        placeholder(t('开始写作，输入 # 和空格设置标题')),
        history(),findExtension,
        start.text.length>1000000?[]:[
          markdown({extensions:GFM,addKeymap:false,completeHTMLTags:false,pasteURLAsLink:false}),
          syntaxHighlighting(colors)
        ],
        keymap.of([
          {key:'Mod-Enter',run:target=>{
            const spec=checkTasks(target.state)
            if(!spec) return false
            target.dispatch(spec)
            return true
          }},
          {key:'Enter',run:insertNewlineContinueMarkupCommand({nonTightLists:false})},
          {key:'Backspace',run:deleteMarkupBackward},indentWithTab,...historyKeymap,...defaultKeymap
        ]),
        EditorState.changeFilter.of(tr=>{
          if(!tr.docChanged) return true
          if(session?.readOnly()) return false
          if(tr.newDoc.length>24*1024*1024) {
            queueMicrotask(()=>hooks.toast(t('内容过长，本次输入未插入')))
            return false
          }
          return true
        }),
        EditorView.updateListener.of(update=>{
          if(update.docChanged) {
            session.change()
            preview.schedule()
          }
          if(update.docChanged || update.selectionSet) {
            position(update.state)
            counts?.schedule(update.docChanged)
          }
        })
      ]
    })
  })
  // Text expansion tools and accessibility input can deliver a whole page
  // as one insertText. Avoid letting Chromium build thousands of DOM lines
  // before the virtual editor sees it. Ordinary typing, dictation corrections,
  // composition and clipboard paste stay on their native paths.
  view.contentDOM.addEventListener('beforeinput',event=>{
    if(event.inputType!=='insertText' || !event.data || event.data.length<4096 ||
       event.defaultPrevented || !event.cancelable || event.isComposing || view.composing) return
    if(event.getTargetRanges().length) return
    event.preventDefault()
    view.dispatch(view.state.replaceSelection(event.data),{
      scrollIntoView:true,userEvent:'input.type',annotations:isolateHistory.of('full')
    })
  },{signal,capture:true})
  document.addEventListener('moyue-spelling',()=>spelling.set(view,locale.spellcheck),{signal})
  function destroy() {
    lifetime.abort()
    view.destroy()
    root.remove()
  }
  session=editSession(root,view,start,hooks,()=>preview.show(),destroy,signal)
  preview=livePreview(view,pane,session.file,()=>layout,hooks.toast,signal)
  function focus() {
    if(layout==='preview') pane.focus({preventScroll:true})
    else view.focus()
  }
  function setMode(next:Layout,remember=true) {
    if(session.locked()) return
    dismissPopup(root)
    if(remember && next!=='preview') {
      preferred=next
      localStorage.setItem('moyue.editor-layout',preferred)
    }
    const old=layout
    const ratio=(el:HTMLElement)=>el.scrollTop/Math.max(1,el.scrollHeight-el.clientHeight)
    const at=ratio(old==='preview'?pane:view.scrollDOM)
    layout=next==='both' && !wide.matches?'source':next
    root.dataset.layout=layout
    for(const [id,button] of modes) {
      button.hidden=id==='both' && !wide.matches
      button.ariaPressed=String(id===layout)
    }
    source.hidden=toolbar.bar.hidden=layout==='preview'
    pane.hidden=layout==='source'
    if(layout==='preview') dismissFind(view)
    preview.show()
    counts?.schedule()
    view.requestMeasure()
    if(layout==='preview') pane.scrollTop=at*(pane.scrollHeight-pane.clientHeight)
    else if(old==='preview') view.scrollDOM.scrollTop=at*(view.scrollDOM.scrollHeight-view.scrollDOM.clientHeight)
    focus()
  }
  wide.addEventListener('change',()=>{
    if(layout!=='preview') setMode(preferred,false)
    else modes.get('both')!.hidden=!wide.matches
  },{signal})
  window.addEventListener('resize',()=>dismissPopup(root),{signal})
  function apply(spec:TransactionSpec) {
    if(!signal.aborted && !session.locked()) {
      view.dispatch(spec)
      view.focus()
    }
  }
  async function run(tool:Tool) {
    if(session.locked() || picking || signal.aborted || view.composing || layout==='preview') return
    const state=view.state
    const {from,to}=state.selection.main
    if(tool==='undo' || tool==='redo') {
      if(document.activeElement instanceof HTMLInputElement) {
        document.execCommand(tool)
        return
      }
      if(tool==='undo') undo(view)
      else redo(view)
    } else if(tool==='indent' || tool==='outdent') {
      if(tool==='indent') indentMore(view)
      else indentLess(view)
    } else if(tool==='find') {
      showFind(view,'find')
      return
    } else if(tool==='image' || tool==='table' || tool==='link') {
      picking=true
      try {
        if(tool==='image') {
          const result=await window.reader.editImage(start.id)
          if(signal.aborted) return
          if(result && 'error' in result) hooks.toast(result.error)
          else if(result && view.state.doc===state.doc)
            apply(makeLink(state,state.sliceDoc(from,to)||result.alt,result.src,true))
        } else if(tool==='link') {
          if(to-from>8192) {hooks.toast(t('请选择较短的链接文字'));return}
          const values=await linkDialog(root,state.sliceDoc(from,to))
          if(values) apply(makeLink(state,values[0],values[1]))
        } else {
          const selected=state.sliceDoc(from,to)
          if(selected.length>200000 || selected.split('\n').length>201 || selected.split('\n').some(row=>row.split('\t').length>20)) {
            hooks.toast(t('表格最多支持 20 列、200 行正文，请缩小选区'))
            return
          }
          const values=await tableDialog(root,selected)
          if(values) {
            const spec=makeTable(state,Number(values[0]),Number(values[1]))
            if(spec) apply(spec)
          }
        }
      } catch {hooks.toast(t('未能插入，请重试'))}
      finally {picking=false}
    } else apply(format(state,tool))
    if(!signal.aborted && !session.locked()) view.focus()
  }

  async function command(cmd:Command) {
    if(signal.aborted) return
    if(cmd==='quit' || cmd==='closeWindow') {await session.finish(cmd);return}
    if(session.locked()) {
      if(cmd==='save') await session.save()
      if(cmd==='closeTab' || cmd==='edit') await session.finish()
      return
    }
    const modal=root.querySelector<HTMLDialogElement>('dialog[open]')
    if(modal) {if(cmd==='closeTab') modal.close();return}
    if(view.composing || picking) {
      if(view.composing) hooks.toast(t('请先完成当前文字输入'))
      return
    }
    switch(cmd) {
      case 'closeTab':case 'edit': await session.finish();break
      case 'save':case 'saveAs': await session.save(cmd==='saveAs');break
      case 'undo':case 'redo': await run(cmd);break
      case 'find':case 'replace':case 'next':case 'prev':
        if(layout==='preview') setMode('source',false)
        showFind(view,cmd)
        break
      case 'larger':case 'smaller':case 'resetSize':
        changeSize(cmd==='resetSize'?0:cmd==='larger'?1:-1)
        view.requestMeasure()
        preview.relayout()
        break
      case 'split': setMode(layout==='source'?wide.matches?'both':'preview':'source');break
      case 'spelling':
        if(locale.textServices && !await savePreference({spellcheck:!locale.spellcheck}))
          hooks.toast(t('无法保存设置，请检查本机存储权限'))
        break
      case 'appearance':aa.click();break
    }
  }
  window.addEventListener('keydown',event=>{
    if(event.isComposing || event.keyCode===229 || root.querySelector('dialog[open]')) return
    if(event.key==='Escape') {
      if(document.querySelector('#menu:not([hidden])') || root.querySelector(':popover-open')) return
      if(dismissFind(view)) {event.preventDefault();view.focus()}
      else if(layout==='preview') setMode(preferred,false)
      return
    }
    // On a Mac, Control+E/F/B/N and similar keys are native text navigation.
    if(!event.metaKey && (!event.ctrlKey || navigator.platform.startsWith('Mac'))) return
    const key=(event.altKey?'alt-':'')+(event.shiftKey?'shift-':'')+event.code
    const cmd=commands[key]
    if(cmd==='new' || cmd==='open' || cmd==='settings') {
      event.preventDefault()
      event.stopPropagation()
      void hooks.command(cmd)
      return
    }
    if(event.target instanceof HTMLInputElement && (cmd==='undo' || cmd==='redo' || !cmd)) return
    if(cmd || Object.hasOwn(tools,key)) {
      event.preventDefault()
      event.stopPropagation()
      if(cmd) void command(cmd)
      else void run(tools[key])
    }
  },{capture:true,signal})
  // CodeMirror would otherwise insert an arbitrary file's bytes on drop.
  for(const event of ['dragover','drop'] as const) root.addEventListener(event,e=>{
    if(e.dataTransfer?.types.includes('Files')) {
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect='none'
    }
  },{capture:true,signal})
  setMode(preferred,false)
  if(initial) view.dispatch({effects:EditorView.scrollIntoView(initial,{y:'center'})})
  position(view.state)
  counts=editorCounts(stats,view,pane,preview.stats,signal)
  return {command,finish:session.finish,changed:session.check,relocate:session.relocate}
}
