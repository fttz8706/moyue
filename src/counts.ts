import {isEnglish,t,number,itemCount} from '../shared/i18n'
import {minutes,statistics,type Statistics} from '../shared/statistics'
import {prefs} from './appearance'
import {el} from './ui'
import {longStatistics} from './prose-parser'

export function countLabel(value:Statistics,selected=false) {
  const {words,cjk}=value,parts:string[]=[]
  if(words || !cjk) parts.push(isEnglish()?itemCount(words,'word'):t('{0} 词',number(words)))
  if(cjk) parts.push(isEnglish()?itemCount(cjk,words?'CJK character':'character'):t('{0} 字',number(cjk)))
  return selected?t('已选 {0}',parts.join(' · ')):parts.join(' · ')
}

export function countControl(button:HTMLButtonElement,time?:HTMLElement) {
  const card=el('div','','stat-card floating')
  card.popover='auto'
  button.parentElement!.append(card)
  button.popoverTargetElement=card
  button.setAttribute('aria-haspopup','dialog')
  card.role='dialog'
  button.onmousedown=event=>event.preventDefault()
  card.ontoggle=e=>{
    if(e.newState==='closed') return
    const bounds=button.getBoundingClientRect()
    card.style.left=Math.min(innerWidth-card.offsetWidth-10,Math.max(10,bounds.left-6))+'px'
    card.style.bottom=innerHeight-bounds.top+6+'px'
  }
  let data:Statistics|undefined,selection=false
  function refresh() {
    if(!data) return
    const value=data
    const duration=minutes(value,prefs.englishWpm)
    const title=selection?t('选区统计'):t('文档统计')
    button.title=title
    button.textContent=countLabel(value,selection)
    button.ariaLabel=title+' · '+button.textContent
    button.ariaPressed=String(selection)
    button.disabled=false
    if(time) {
      time.parentElement!.hidden=!duration
      time.textContent=duration?t('约 {0} 分钟',number(duration)):''
      time.title=t('在设置中调整英文阅读速度')
    }
    card.ariaLabel=title
    card.replaceChildren(el('strong',title))
    function row(key:string,value:string) {
      const line=el('div',key)
      line.append(el('b',value))
      card.append(line)
    }
    row(t('英文词数'),number(value.words))
    if(value.cjk) row(t('中日韩文字'),number(value.cjk))
    row(t('字符数'),number(value.characters))
    if(duration) row(t('预计阅读时间'),t('{0} 分钟',number(duration)))
    card.append(el('small',t('仅统计可读正文，不含代码、公式和链接地址。')))
  }
  return {
    refresh,
    show(value:Statistics,selected=false) {
      if(data===value && selection===selected) return
      data=value
      selection=selected
      refresh()
    },
    unavailable(counting=false) {
      data=undefined
      button.textContent=counting?t('正在统计…'):t('未能统计词数')
      button.disabled=true
      button.removeAttribute('aria-label')
    }
  }
}

const excluded='button,pre:not(.raw),code,.katex,.katex-block,.code-head,.footnote-ref,.footnote-backref,.markdown-alert-title,.doc-property'
const boundaries=new Set('P LI TD TH H1 H2 H3 H4 H5 H6 BLOCKQUOTE BR DIV SUMMARY'.split(' '))
// Read only the selected fragment. Cloning a Range containing remote images
// can reload them, so walk the existing text nodes without moving or cloning.
export function selectionStats(article:HTMLElement):Statistics|undefined {
  const selection=getSelection()
  if(!selection?.rangeCount || selection.isCollapsed || !article.contains(selection.anchorNode) ||
    !article.contains(selection.focusNode)) return
  const range=selection.getRangeAt(0)
  const raw=article.querySelector('pre.raw')
  if(raw && raw.contains(range.commonAncestorContainer)) {
    const text=range.toString()
    if(article.dataset.source==='markdown') {
      try {return longStatistics(text)} catch { /* Preserve plain text fallback. */ }
    }
    return statistics(text)
  }
  const root=range.commonAncestorContainer
  const ancestor=root instanceof Element?root:root.parentElement
  if(!ancestor || ancestor.closest(excluded)) return statistics('')
  let content=''
  function visit(node:Node) {
    if(!range.intersectsNode(node)) return
    if(node instanceof Text) {
      content+=node.data.slice(node===range.startContainer?range.startOffset:0,
        node===range.endContainer?range.endOffset:node.length)
    } else if(node instanceof Element) {
      if(node.matches(excluded)) {content+=' ';return}
      if(boundaries.has(node.tagName)) content+='\n'
      for(const child of node.childNodes) visit(child)
      if(boundaries.has(node.tagName)) content+='\n'
    }
  }
  visit(root)
  return statistics(content.trim().replace(/https?:\/\/[^\s]+/gi,' '))
}

export function readerCounts(main:HTMLElement,article:()=>HTMLElement) {
  const control=countControl(document.querySelector<HTMLButtonElement>('#count')!,document.getElementById('time')!)
  const compared=document.querySelector<HTMLElement>('#secondary article')!
  let original:Statistics|undefined,timer=0
  document.addEventListener('moyue-statistics',control.refresh)
  document.addEventListener('selectionchange',()=>{
    clearTimeout(timer)
    if(!original) return
    if(main.closest('[inert]')) {control.show(original);return}
    const selection=getSelection()
    if(!selection?.anchorNode || selection.isCollapsed ||
      (!article().contains(selection.anchorNode) && !compared.contains(selection.anchorNode))) {
      control.show(original)
      return
    }
    timer=window.setTimeout(()=>{
      const selected=selectionStats(article())||selectionStats(compared)
      if(original) control.show(selected||original,!!selected)
    },85)
  })
  return (stats:Statistics)=>{
    clearTimeout(timer)
    original=stats
    control.show(stats)
  }
}
