import {readingHistoryLimit} from '../native/shared'
import {el,control} from './ui'
import {icon} from './icons'
import {prefs} from './appearance'
import {savedPlaces,referencePlaces} from './places'
import {applyRestore,parseBackup,planRestore,serializeBackup,type Backup,type Records} from './reading-backup'
import type {Mark} from './marks'

export function backupDialog(actions:{
  marks:()=>Mark[],capture:()=>void,restored:(records:Records,prior:Records)=>void,toast:(message:string)=>void
}) {
  const current=():Records=>({annotations:actions.marks(),places:savedPlaces(),referencePlaces:referencePlaces()})
  const dialog=el('dialog','','sheet')
  dialog.id='backup'
  dialog.setAttribute('aria-labelledby','backup-title')
  const head=el('div','','sheet-head')
  const title=el('strong')
  title.id='backup-title'
  head.append(icon('ArchiveRestore',19),title,control('X','关闭备份与恢复',()=>dialog.close()))
  const file=el('div','','backup-file')
  const stats=el('div','','backup-stats')
  const message=el('p')
  const choice=el('label','记录冲突时')
  const prefer=el('select')
  prefer.id='backup-conflicts'
  prefer.add(new Option('保留本机版本','local'))
  prefer.add(new Option('采用备份版本','backup'))
  choice.append(prefer)
  const status=el('div','','backup-status')
  status.role='status'
  const buttons=el('div','','sheet-actions')
  const choose=el('button'),cancel=el('button','取消','cancel'),confirm=el('button','','primary')
  choose.id='choose-backup'
  cancel.onclick=()=>dialog.close()
  buttons.append(choose,cancel,confirm)
  dialog.append(head,file,stats,message,choice,status,buttons)
  document.body.append(dialog)
  dialog.onclose=()=>dialog.remove()
  function counts(data:Records) {
    const bookmarks=data.annotations.filter(m=>m.bookmark).length
    stats.replaceChildren()
    const items:[number,string][]=[
      [data.annotations.length-bookmarks,'批注与高亮'],[bookmarks,'书签'],
      [Object.keys(data.places).length,'主文进度'],[Object.keys(data.referencePlaces).length,'右栏进度']
    ]
    for(const [count,label] of items) {
      const cell=el('div')
      cell.append(el('strong',String(count)),el('span',label))
      stats.append(cell)
    }
    return items.some(([count])=>count)
  }
  function report(text:string,error=false) {
    status.classList.toggle('error',error)
    status.textContent=text
  }
  const help='选择备份后可先核对记录，再决定是否恢复。'
  async function run(operation:()=>Promise<void>) {
    const trigger=document.activeElement
    choose.disabled=confirm.disabled=true
    report(help)
    try {await operation()}
    catch {report('操作未完成，请检查备份文件和本机存储空间。',true)}
    finally {
      choose.disabled=false
      if(dialog.open) {
        if(confirm.id==='save-backup') confirm.disabled=!counts(current())
        // Restore focus only after re-enabling the trigger. A second Enter
        // from the system picker must never confirm a restore.
        if(trigger===confirm) confirm.focus()
        else choose.focus()
      }
    }
  }
  function preview(name:string,backup:Backup) {
    title.textContent='确认恢复阅读记录'
    file.hidden=false
    const filename=el('bdi',name)
    filename.title=name
    file.replaceChildren(filename,el('span',new Date(backup.created).toLocaleString('zh-CN')))
    counts(backup)
    choose.replaceChildren(icon('ChevronLeft',15),'返回')
    choose.onclick=()=>{overview();choose.focus()}
    confirm.id='restore-backup'
    prefer.value='local'
    let local=current()
    function review() {
      const overwrite=prefer.value==='backup'
      const plan=planRestore(local,backup,overwrite,prefs.remember)
      choice.hidden=!plan.conflicts
      const info=['新增 '+plan.added+' 条','相同 '+plan.identical+' 条','冲突 '+plan.conflicts+' 条']
      if(plan.skipped) info.push('跳过 '+plan.skipped+' 条进度')
      report(info.join(' · '))
      const skip=!plan.skipped?'':prefs.remember?'每栏最多保留 '+readingHistoryLimit+' 篇进度，超出的记录将跳过。':'已关闭“记住阅读位置”，将跳过备份中的进度。'
      const conflict=plan.conflicts && overwrite?'将替换本机冲突的 '+plan.conflicts+' 条记录。':'保留本机已有记录。'
      message.textContent=conflict+skip+'按原路径匹配，不会打开或修改原文。'
      confirm.disabled=!plan.changed
      if(plan.overLimit) report('合并后批注、高亮和书签将超过 1 万条，无法恢复。',true)
      confirm.textContent=plan.overLimit?'无法恢复':plan.changed?'恢复 '+plan.changed+' 条':'无需恢复'
      return plan
    }
    prefer.onchange=()=>review()
    review()
    confirm.onclick=()=>{
      const fresh=current()
      if(JSON.stringify(fresh)!==JSON.stringify(local)) {
        local=fresh
        prefer.value='local'
        review()
        report('本机记录有变化，已重新计算。请再次确认。')
        return
      }
      const plan=review()
      if(!plan.changed) return
      try {applyRestore(localStorage,plan.records,prefs.remember)}
      catch {report('恢复失败，已保留本机记录。请检查可用存储空间。',true);return}
      dialog.close()
      actions.restored(plan.records,local)
      actions.toast('已恢复 '+plan.changed+' 条阅读记录')
    }
  }
  function overview() {
    title.textContent='阅读备份与恢复'
    file.hidden=choice.hidden=true
    message.textContent='备份含原文件路径、摘录和私人笔记，以未加密的 JSON 保存。请妥善保管。备份不含文档全文、草稿和设置。'
    report(help)
    choose.replaceChildren(icon('FolderOpen',15),'选择备份…')
    choose.onclick=()=>void run(async()=>{
      const result=await window.reader.readBackup()
      if(!result || !dialog.open) return
      if('error' in result) return report(result.error,true)
      try {preview(result.name,parseBackup(result.json))}
      catch(error) {report(error instanceof Error?error.message:'备份文件无效',true)}
    })
    confirm.id='save-backup'
    confirm.disabled=!counts(current())
    confirm.replaceChildren(icon('FileDown',15),'导出备份…')
    confirm.onclick=()=>void run(async()=>{
      actions.capture()
      let json:string
      try {json=serializeBackup(current())}
      catch(error) {report(error instanceof Error?error.message:'无法导出阅读记录',true);return}
      const result=await window.reader.saveBackup(json)
      if(!result || !dialog.open) return
      if('error' in result) return report(result.error,true)
      dialog.close()
      actions.toast('阅读备份已保存')
    })
  }
  overview()
  dialog.showModal()
  choose.focus()
}
