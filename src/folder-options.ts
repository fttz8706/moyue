import {t} from '../shared/i18n'
import type {FolderEntry,FolderSort} from '../native/shared'
import {$,read} from './ui'
import {icon} from './icons'

type Options={sort:FolderSort,descending:boolean,hideEmpty:boolean,counts:boolean}
const key='moyue.folderOptions'
const defaults:Options={sort:'name',descending:false,hideEmpty:false,counts:false}
const labels={manual:[t('手动排序'),t('手动排序')],name:[t('名称升序'),t('名称降序')],size:[t('小文件优先'),t('大文件优先')],modified:[t('最早修改优先'),t('最近修改优先')]}

export function folderOptions(onChange:(previous:Options)=>void) {
  const saved=read<Options>(key,defaults)
  const options={...defaults,...saved}
  if(!Object.hasOwn(labels,options.sort)) options.sort='name'
  const button=$('#sort-folders'),pane=$('#folder-options')
  const hide=$<HTMLInputElement>('#folder-hide-empty')
  const counts=$<HTMLInputElement>('#folder-counts')
  const direction=$('[data-sort-direction]')
  function update() {
    hide.checked=options.hideEmpty
    counts.checked=options.counts
    for(const item of pane.querySelectorAll<HTMLButtonElement>('[data-sort]'))
      item.ariaPressed=String(options.sort===item.dataset.sort)
    const text=labels[options.sort][Number(options.descending)]
    button.title=t('排序与显示 · ')+text
    direction.hidden=options.sort==='manual'
    direction.replaceChildren(icon(options.descending?'ArrowDown':'ArrowUp',15),text)
    direction.title=t('切换为')+labels[options.sort][Number(!options.descending)]
  }
  function set(change:Partial<Options>) {
    const previous={...options}
    Object.assign(options,change)
    localStorage.setItem(key,JSON.stringify(options))
    update()
    onChange(previous)
  }
  for(const item of pane.querySelectorAll<HTMLButtonElement>('[data-sort]')) {
    item.append(icon('Check',15))
    const sort=item.dataset.sort as FolderSort
    item.onclick=()=>{if(sort!==options.sort)set({sort,descending:sort!=='name'})}
  }
  direction.onclick=()=>set({descending:!options.descending})
  counts.onchange=()=>set({counts:counts.checked})
  hide.onchange=()=>set({hideEmpty:hide.checked})
  function position() {
    const anchor=button.getBoundingClientRect()
    pane.style.left=Math.max(10,anchor.right-44)+'px'
    pane.style.top=Math.max(10,Math.min(innerHeight-pane.offsetHeight-12,anchor.bottom+5))+'px'
  }
  pane.ontoggle=()=>{
    const shown=pane.matches(':popover-open')
    button.ariaExpanded=String(shown)
    if(shown)position()
  }
  window.addEventListener('resize',()=>{if(pane.matches(':popover-open')) pane.hidePopover()})
  update()
  return {options,manual:()=>set({sort:'manual',descending:false}),status:(partial:boolean)=>{
    pane.querySelector('small')!.textContent=partial?t('部分目录无法实时统计，可手动刷新。'):t('子目录中的文档也计入总数。')
  }}
}

// Listings arrive in natural name order. Keep folders first and reuse the
// original array on the default path. Ties retain stable natural order.
export function arranged(entries:FolderEntry[],options:Options,order:string[]=[]) {
  const {sort,descending}=options
  if(sort==='name' && !descending) return entries
  const folders=entries.filter(e=>e.directory),docs=entries.filter(e=>!e.directory)
  if(sort==='manual') {
    const rank=new Map(order.map((name,i)=>[name,i]))
    docs.sort((a,b)=>(rank.get(a.name)??order.length)-(rank.get(b.name)??order.length))
  } else if(sort==='name') {folders.reverse();docs.reverse()}
  else {
    docs.sort((a,b)=>{
      const x=a[sort],y=b[sort]
      if(x===undefined || y===undefined) return Number(x===undefined)-Number(y===undefined)
      return (x-y)*(descending?-1:1)
    })
  }
  return folders.concat(docs)
}
