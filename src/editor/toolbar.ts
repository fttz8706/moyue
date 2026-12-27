import {t,isEnglish} from '../../shared/i18n'
import {createElement, Bold, Italic, Strikethrough, Undo2, Redo2, Code, SquareCode, TextQuote, List, ListOrdered,
  ListChecks, ImagePlus, Link2, Table2, Minus, IndentIncrease, IndentDecrease, Search} from 'lucide'
import {undoDepth,redoDepth} from '@codemirror/commands'
import type {EditorState} from '@codemirror/state'
import {icon} from '../icons'
import {el} from '../ui'
import {blockType,type Format} from './format'
import {popup,dismissPopup} from './dialog'

export type Tool=Format|'undo'|'redo'|'link'|'image'|'table'|'find'|'indent'|'outdent'

export function toolBar(root:HTMLElement,run:(tool:Tool)=>void) {
  const bar=el('div','','edit-toolbar')
  bar.role='toolbar'
  bar.ariaLabel=t('Markdown 格式')
  const items=new Map<Tool,HTMLButtonElement>()
  function tool(key:Tool,glyph:typeof Bold,name:string,shortcut='') {
    const button=el('button')
    button.ariaLabel=name
    button.title=name+(shortcut?'  '+shortcut:'')
    button.dataset.tool=String(key)
    button.append(createElement(glyph,{width:17,height:17,'stroke-width':1.9,'aria-hidden':'true'}))
    button.onclick=()=>run(key)
    items.set(key,button)
    bar.append(button)
    return button
  }
  const separator=()=>bar.append(el('i','','divider'))
  const undo=tool('undo',Undo2,t('撤销'),'⌘Z')
  const redo=tool('redo',Redo2,t('重做'),'⇧⌘Z')
  separator()
  const heading=el('button','','edit-heading')
  const level=el('span',t('正文'))
  heading.dataset.tool='heading'
  heading.title=t('段落样式  ⌘1–6')
  heading.ariaLabel=t('段落样式')
  heading.append(level,icon('ChevronDown',13))
  let current=0
  popup(root,heading,'edit-headers',()=>{
    const menu=el('div')
    for(let i=0;i<=6;i++) {
      const b=el('button',i?t('标题 ')+i:t('正文'))
      b.dataset.level=String(i)
      b.ariaPressed=String(i===current)
      b.onclick=()=>{dismissPopup(root);run(i)}
      b.append(el('kbd',i?'⌘'+i:'⌥⌘0'))
      menu.append(b)
    }
    return menu
  },true)
  bar.append(heading)
  separator()
  tool('bold',Bold,t('加粗'),'⌘B')
  tool('italic',Italic,t('斜体'),'⌘I')
  tool('strike',Strikethrough,t('删除线'),'⇧⌘X')
  separator()
  tool('bullet',List,t('无序列表'),'⇧⌘8')
  tool('ordered',ListOrdered,t('有序列表'),'⇧⌘7')
  tool('task',ListChecks,t('待办列表'),t('⇧⌘9   切换勾选  ⌘↩'))
  tool('quote',TextQuote,t('引用'),'⇧⌘.')
  separator()
  tool('code',Code,t('行内代码'),'⇧⌘C')
  tool('fence',SquareCode,t('代码块'),'⌥⌘C')
  separator()
  tool('link',Link2,t('插入链接'),'⌘K')
  tool('image',ImagePlus,t('插入本地图片'))
  tool('table',Table2,t('插入表格'))
  tool('rule',Minus,t('插入分隔线'))
  const indentation=el('i','','divider indent')
  bar.append(indentation)
  tool('outdent',IndentDecrease,t('减少缩进'),'⇧Tab').className='indent'
  tool('indent',IndentIncrease,t('增加缩进'),'Tab').className='indent'
  separator()
  tool('find',Search,t('查找与替换'),'⌘F')
  bar.onmousedown=e=>{
    if((e.target as Element).closest('button') && e.button===0) e.preventDefault()
  }
  function refresh(state:EditorState) {
    undo.disabled=undoDepth(state)===0
    redo.disabled=redoDepth(state)===0
    const line=state.doc.lineAt(state.selection.main.head)
    const block=blockType(state.doc.sliceString(line.from,Math.min(line.from+120,line.to)))
    current=typeof block==='number'?block:0
    const label=current?t('标题 ')+current:t('正文')
    level.textContent=label
    level.dataset.short=current?'H'+current:'¶'
    if(isEnglish()) heading.ariaLabel=t('段落样式')+' · '+label
    for(const key of ['bullet','ordered','task','quote'] as const) items.get(key)!.ariaPressed=String(block===key)
  }
  return {bar,refresh}
}
