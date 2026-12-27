import {t} from '../shared/i18n'
import { app, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { realpath, rename } from 'node:fs/promises'
import { basename, dirname, join, parse, relative, sep } from 'node:path'
import { blank, DraftStore, hasChanged, openSource, sameFile, saveSource, writingError, type Source } from './writer'
import { inside, isMarkdown } from './folders'
import { markdownExtensions, type EditError, type EditFile, type EditRequest, type EditStart, type ExitMode } from './shared'

type Session = Source & {id:string,dirty:boolean}
type Options = {
  window:()=>BrowserWindow|null
  current:()=>string
  allowed:(path:string)=>boolean
  folder:(path:string)=>boolean
  update:()=>void
  saved:(path:string)=>void
}
const expired=()=>t('编辑会话已结束，请重新打开文档')
const imageTypes=['png','jpg','jpeg','gif','webp','svg','avif','bmp','ico']

// One active editor per window. The renderer gets a token, never a general
// write(path, data) capability. Queue saves, draft snapshots and cleanup so a
// delayed draft cannot resurrect discarded text or overwrite a newer snapshot.
export function writingBridge(options:Options) {
  const store=new DraftStore(join(app.getPath('userData'),'editing-draft.json'))
  let session:Session|undefined
  let pending=Promise.resolve()
  function serial<T>(event:IpcMainInvokeEvent,task:()=>Promise<T>) {
    const next=pending.then(()=>{
      const contents=options.window()?.webContents
      if(!contents || event.sender!==contents || event.senderFrame!==contents.mainFrame) throw new Error(expired())
      return task()
    })
    pending=next.then(()=>{},()=>{})
    return next
  }
  async function start(request:EditRequest):Promise<EditStart|EditError|null> {
    if(session) return {error:t('请先完成当前编辑')}
    let text='',cursor=0,conflict=false,draftName=''
    let source:Source=blank()
    const recovered=request?.kind==='recover'
    if(recovered) {
      const draft=await store.read().catch(async error=>{
        // Quarantine malformed snapshots. Never overwrite their raw contents.
        await rename(store.path,store.path+'.unreadable-'+randomUUID()).catch(()=>{})
        throw error
      })
      if(!draft) return null
      text=draft.text
      cursor=draft.cursor
      draftName=draft.draftName||''
      if(draft.path) {
        const path=draft.path
        const actual=options.allowed(path)?await openSource(path).catch(()=>null):null
        if(actual && actual.text===text) {
          await store.clear()
          return null
        }
        if(actual && sameFile(draft.base,actual.base)) source=actual
        else {
          conflict=true
          source={base:draft.base,file:{...blank(dirname(path)).file,path,name:basename(path)}}
        }
      } else if(draft.folder && options.folder(draft.folder)) source=blank(draft.folder)
    } else {
      if(existsSync(store.path)) return {error:t('有待恢复的草稿，请重新打开墨阅')}
      if(request?.kind==='edit') {
        const path=request.path
        if(!path || path!==options.current() || !isMarkdown(path)) return {error:t('请先打开一个 Markdown 文件')}
        const loaded=await openSource(path)
        if(path!==options.current()) return {error:t('文档已切换，请重新进入编辑')}
        source=loaded
        text=loaded.text
      } else if(request?.kind==='new') {
        const folder=request.folder
        if(folder && (!options.folder(folder) || await realpath(folder)!==folder))
          return {error:t('无法访问这个文件夹，请重新打开')}
        source=blank(folder)
      } else return {error:t('不支持此操作')}
    }
    const id=randomUUID()
    session={id,base:source.base,file:source.file,dirty:recovered}
    options.update()
    return {...source.file,id,text,cursor,draftName,recovered,conflict}
  }

  ipcMain.handle('begin-edit',(e,request:EditRequest)=>serial(e,()=>start(request)).catch(writingError))
  ipcMain.handle('edit-changed',(e,id:string)=>serial(e,async()=>
    !!session && session.id===id && hasChanged(session)).catch(()=>true))
  ipcMain.on('edit-dirty',(e,id:string,dirty:boolean)=>{
    if(e.sender===options.window()?.webContents && session?.id===id && session && session.dirty!==dirty) {
      session.dirty=!!dirty
      options.update()
    }
  })
  ipcMain.handle('edit-draft',(e,id:string,text:string|null,cursor:number,draftName?:string)=>serial(e,async()=>{
    if(!session || session.id!==id) return expired()
    if(text===null) await store.clear()
    else {
      const {file,base}=session
      await store.put({path:file.path,folder:file.folder,base,text,cursor,draftName:file.path?undefined:draftName})
    }
    return ''
  }).catch(()=> t('未能更新本机草稿，请尽快保存文档')))

  async function save(id:string,text:string,copy:boolean,draftName=''):Promise<EditFile|EditError|null> {
    const current=session,win=options.window()
    if(!current || current.id!==id || !win) return {error:expired()}
    const {file}=current
    if(file.path && !copy && !options.allowed(file.path))
      return {error:t('此草稿的原文件不可用，请另存为新文件'),conflict:true}
    let destination:string|undefined
    if(copy || !file.path) {
      // A draft name is only a suggested basename. The save panel chooses the path.
      if(!file.path && (typeof draftName!=='string' || /[\/\\:\x00-\x1f]/.test(draftName) || /^\.{1,2}$/.test(draftName)))
        return {error:t('文件名不能是路径，请修改顶部的文件名')}
      const title=file.path?parse(file.name).name+t(' 副本'):draftName || suggestName(text)
      const result=await dialog.showSaveDialog(win,{
        title:file.path?t('另存为新的 Markdown 文件'):t('保存 Markdown 文件'),
        defaultPath:join(file.folder,title+'.md'),buttonLabel:t('保存'),
        filters:[{name:'Markdown',extensions:markdownExtensions}],
        properties:['createDirectory','showOverwriteConfirmation']
      })
      if(result.canceled || !result.filePath) return null
      destination=result.filePath
    }
    if(current!==session) return {error:expired()}
    const saved=await saveSource(current,text,destination)
    if(session===current) {
      current.file=saved.file
      current.base=saved.base
      current.dirty=false
      await store.clear().catch(()=>{})
      options.saved(saved.file.path)
      options.update()
    }
    return saved.file
  }
  ipcMain.handle('save-edit',(e,id:string,text:string,copy:boolean,name?:string)=>serial(e,()=>save(id,text,copy,name)).catch(writingError))
  ipcMain.handle('edit-image',(e,id:string)=>serial(e,async()=>{
    const win=options.window(),current=session
    if(!win || !current || current.id!==id) return {error:expired()}
    const folder=current.file.folder
    if(!current.file.path) return {error:t('请先保存文档，再插入本地图片')}
    const result=await dialog.showOpenDialog(win,{
      title:t('选择文档所在目录或其子目录中的图片'),defaultPath:folder,properties:['openFile'],
      filters:[{name:t('图片'),extensions:imageTypes}]
    })
    if(result.canceled || !result.filePaths[0] || session!==current) return null
    const root=await realpath(folder),image=await realpath(result.filePaths[0])
    if(!inside(root,image) || !imageTypes.includes(parse(image).ext.slice(1).toLowerCase()))
      return {error:t('请先把图片放到文档所在文件夹或其子文件夹中')}
    const src=relative(root,image).split(sep).map(p=>encodeURIComponent(p).replaceAll('(','%28').replaceAll(')','%29')).join('/')
    return {src,alt:parse(image).name}
  }).catch(writingError))
  ipcMain.handle('end-edit',(e,id:string,exit?:ExitMode,keepDraft?:boolean)=>serial(e,async()=>{
    if(!session || session.id!==id) return expired()
    const warning=keepDraft?'':await store.clear().then(()=>'').catch(()=>t('未能删除本机草稿，下次打开时可能再次显示'))
    session=undefined
    options.update()
    if(exit==='quit') setImmediate(()=>app.quit())
    else if(exit==='closeWindow') setImmediate(()=>options.window()?.close())
    return warning
  }))
  return {
    active:()=>session,
    relocate(move:(path:string)=>string) {
      if(!session) return
      const {file,base}=session
      file.folder=move(file.folder)
      if(file.path) {
        file.path=move(file.path)
        file.name=basename(file.path)
        if(base) base.target=move(base.target)
      }
      options.update()
    },
    async restart() {
      await pending
      if(session) {
        session=undefined
        options.update()
      }
      return existsSync(store.path)
    },
    detach(){session=undefined}
  }
}

function suggestName(text:string) {
  const title=text.slice(0,4096).match(/^#{1,6}[ \t]+(.+)/m)?.[1]
  return Array.from((title||'').replace(/[\u0000-\u001f\\/:*?"<>|]/g,' ').replace(/^[.\s]+|[#.\s]+$/g,'').trim())
    .slice(0,50).join('').replace(/(\.md)+$/i,'') || t('未命名')
}
