import {t} from '../shared/i18n'
import {$,el,nameOf} from './ui'
import {renderDocument,type DocumentView} from './render'
import {reveal} from './motion'

// Independent from the reading deck: browsing with Space changes neither
// navigation history, tabs, the watched document nor the saved scroll offset.
export function quickLook(open:(path:string,right?:boolean)=>Promise<void>) {
  const dialog=$<HTMLDialogElement>('#quick-look')
  const title=$('#quick-look strong'),counter=$('#quick-look .peek-title span')
  const body=$('#quick-look .peek-body'),article=$('#quick-look article')
  const status=$('#quick-look [role=status]')
  const back=$<HTMLButtonElement>('#peek-back'),next=$<HTMLButtonElement>('#peek-next')
  const read=$<HTMLButtonElement>('#peek-open')
  let serial=0,index=0,items:string[]=[],view:DocumentView|undefined
  let returnFocus:(path:string)=>void=()=>{}
  function clear() {
    serial++
    view?.dispose()
    view=undefined
    article.replaceChildren()
  }
  async function select(at:number) {
    if(at<0 || at>=items.length) return
    clear()
    const token=serial
    const path=items[index=at]
    title.textContent=nameOf(path)
    title.title=path
    counter.textContent=(at+1)+' / '+items.length
    back.disabled=at===0
    next.disabled=at===items.length-1
    read.disabled=true
    status.textContent=t('正在读取…')
    body.scrollTop=0
    const file=await window.reader.quickLook(path)
    if(token!==serial || !dialog.open) return
    if(!file) {
      status.textContent=t('可以继续预览同目录的其他文档')
      article.append(el('p',t('无法预览，文件可能已移动或超过大小限制。'),'empty-doc'))
      return
    }
    read.disabled=false
    try {view=renderDocument(article,file,false,s=>status.textContent=s)}
    catch {view=renderDocument(article,file,true,s=>status.textContent=s)}
    status.textContent=file.truncated?t('仅预览开头 24 KiB，打开文档可阅读全文'):t('↑ ↓ 切换文档　　 空格关闭预览')
    reveal(article,[{opacity:.55,translate:'0 3px'},{opacity:1,translate:'none'}],175)
  }
  function commit(right=false) {
    if(read.disabled) return
    const path=items[index]
    returnFocus=()=>{}
    dialog.close()
    void open(path,right)
  }
  $('#peek-close').onclick=()=>dialog.close()
  read.onclick=e=>commit(e.altKey)
  back.onclick=()=>void select(index-1)
  next.onclick=()=>void select(index+1)
  dialog.onkeydown=e=>{
    if(e.isComposing || e.ctrlKey || e.metaKey) return
    const key=e.key
    if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight',' ','Enter'].includes(key)) return
    if(key==='Enter' && (e.target as Element).closest('a,button,summary')) return
    e.preventDefault()
    e.stopPropagation()
    if(key===' ') {if(!e.repeat) dialog.close()}
    else if(key==='Enter') commit(e.altKey)
    else void select(index+(['ArrowUp','ArrowLeft'].includes(key)?-1:1))
  }
  dialog.onclick=e=>{
    if(e.target===dialog) {dialog.close();return}
    const a=(e.target as Element).closest('a')
    if(!a) return
    e.preventDefault()
    const href=a.getAttribute('href')
    if(href?.startsWith('#')) {
      try {
        const dest=view?.anchors.get(decodeURIComponent(href.slice(1)))
        if(dest) {dest.scrollIntoView();return}
      } catch { /* An invalid fragment remains inert. */ }
    }
    status.textContent=t('请先打开文档，再跟随链接')
  }
  dialog.onclose=()=>{
    if(dialog.open) return
    clear()
    returnFocus(items[index])
    items=[]
  }
  return (siblings:string[],path:string,focus:(path:string)=>void)=>{
    if(!siblings.includes(path)) return
    returnFocus=focus
    items=siblings
    dialog.showModal()
    body.focus({preventScroll:true})
    void select(items.indexOf(path))
  }
}
