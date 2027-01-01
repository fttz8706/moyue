import { execFile } from 'node:child_process'
import { installedFonts } from './fonts'
import { saveBackup,readBackup } from './backups'
import { SearchClient } from './search-client'
import { summary } from './search-summary'
import { windowBounds,exportPage,exportNotes,exportCard,translate } from './services'
import { app, ShareMenu, BrowserWindow, dialog, ipcMain, Menu, shell, clipboard, session, nativeTheme, type MenuItemConstructorOptions } from 'electron'
import { readFileSync, writeFileSync, renameSync, type Stats } from 'node:fs'
import { writeFile, stat, realpath } from 'node:fs/promises'
import { dirname, join, parse, extname, isAbsolute, resolve } from 'node:path'
import { readDocument, readSnapshot, watchDocument, readImage, recentFiles, linkedPath, safeExternal, isDocument } from './files'
import { relocated } from './paths'
import { RenameTracker } from './renames'
import { Folders, changeFile, inside } from './folders'
import { writingBridge } from './writing'
import { extensions, type Action, type Command, type OpenRequest, type OpenResult, type SearchOptions } from './shared'

app.setName('墨阅')
let win: BrowserWindow | null = null
let pending = process.argv.slice(app.isPackaged ? 1 : 2).find(p => !p.startsWith('-') && (isAbsolute(p) || isDocument(p))) ?? ''
if(pending) pending=resolve(pending)
// Each user profile owns one recovery file. A second launch from Terminal
// should forward the document to the existing editor, as Finder does.
const primary=app.requestSingleInstanceLock({path:pending})
let ready = false
let deferred: Command | undefined
let current = ''
let reference='',referenceRevision=0
let stopWatching:ReturnType<typeof watchDocument>|undefined
let stopReference:ReturnType<typeof watchDocument>|undefined
let homeVisible=false
let recent: string[] = []
let revision = 0
const allowed = new Set<string>()
const stateFile = (name='history') => join(app.getPath('userData'),name+'.json')
let folders: Folders
let writing:ReturnType<typeof writingBridge>
const searches=new SearchClient()

let openFiles:string[]=[],visibleFolders:string[]=[]
const renames=new RenameTracker((from,to)=>{
  const move=relocated(from,to)
  folders.relocate(move)
  savePaths('folders',folders.paths())
  for(const path of [...allowed]) if(move(path)!==path) {
    allowed.delete(path)
    allowed.add(move(path))
  }
  openFiles=openFiles.map(move)
  visibleFolders=visibleFolders.map(move)
  recent=[...new Set(recent.map(move))]
  savePaths('history',recent)
  writing.relocate(move)
  if(move(current)!==current) {
    watch(move(current))
    savePaths('active',[current])
  }
  const moved=move(reference)!==reference
  if(moved) watchReference(move(reference))
  searches.dispose()
  trackRenames()
  send({renamed:from,next:to,recent})
  if(moved) send({referenceChanged:reference})
},path=>{
  if(path===current) void stopWatching?.check()
  if(path===reference) void stopReference?.check()
})

function trackRenames() {
  const roots=folders.paths()
  const paths=new Set([...roots,...visibleFolders.filter(p=>folders.allowsScope(p))])
  for(const path of [...openFiles,current,reference]) {
    if(!path) continue
    paths.add(path)
    // Keep watching a document's parent even when its tree is collapsed.
    let parent=dirname(path)
    paths.add(parent)
    while(!paths.has(dirname(parent)) && roots.some(root=>inside(root,dirname(parent)))) {
      parent=dirname(parent)
      paths.add(parent)
    }
  }
  renames.track(paths)
}

function send(action: Action) {
  if (ready && win && !win.isDestroyed()) win.webContents.send('action', action)
}

function savePaths(name:string, paths:string[]) {
  const target = stateFile(name)
  try {
    writeFileSync(target+'.tmp', JSON.stringify(paths), {mode:0o600})
    renameSync(target+'.tmp', target)
  } catch { /* Reading is still available on a read-only profile. */ }
}

function updateTitle() {
  const active=writing?.active()
  win?.setTitle((active?active.file.name+' · 编辑':homeVisible?'阅读主页':current?parse(current).base:'快速入门.md')+' — 墨阅')
  if(process.platform==='darwin') {
    win?.setRepresentedFilename(active?active.file.path:homeVisible?'':current)
    win?.setDocumentEdited(!!active?.dirty)
  }
}

function watch(path:string,version?:Stats) {
  stopWatching?.()
  current = path
  updateTitle()
  stopWatching=path?watchDocument(path,()=>send({changed:path}),version):undefined
}

// Only a deliberate split gets a watcher. Hover cards, Quick Look, and
// reading the main file must never replace this subscription or vice versa.
function watchReference(path:string,version?:Stats) {
  stopReference?.()
  reference=path
  stopReference=path?watchDocument(path,()=>send({referenceChanged:path}),version):undefined
}
function closeReference() {
  referenceRevision++
  watchReference('')
}
async function openReference(path:string,link?:string) {
  if(!win || writing.active()) return null
  const id=++referenceRevision
  try {
    let target:string
    if(link) {
      if(path!==reference || !allowed.has(path)) return null
      target=linkedPath(path,link)
      if(!allowed.has(target) && !await folders.allowsFile(target) && await realpath(target)!==target)
        throw new Error()
    } else {
      if(!allowed.has(path) && !await folders.allowsFile(path)) throw new Error()
      target=path
    }
    const {file,version}=await readSnapshot(target)
    if(!win || id!==referenceRevision || writing.active()) return null
    allowed.add(target)
    watchReference(target,version)
    trackRenames()
    return file
  } catch {
    return id===referenceRevision?{error:'无法读取对照文档，请检查文件和读取权限'}:null
  }
}

type Request = OpenRequest | {kind:'drop', path:string}
function remember(path:string,version?:Stats) {
  allowed.add(path)
  if (path !== current || recent[0] !== path) {
    recent = recentFiles(recent,path)
    savePaths('history',recent)
  }
  watch(path,version)
  trackRenames()
}
async function openDocument(request: Request): Promise<OpenResult> {
  if (!win || writing.active()) return null
  const serial = ++revision
  try {
    if (request.kind === 'folder') {
      const result = await dialog.showOpenDialog(win, {
        title:'打开文件夹',buttonLabel:'打开',properties:['openDirectory','multiSelections']
      })
      if (result.canceled || serial !== revision) return null
      const added = await folders.add(result.filePaths)
      savePaths('folders',folders.paths())
      return {folders:added}
    }
    if (request.kind === 'guide') {
      watch('')
      return {file:{name:'快速入门.md',path:'',text:'',encoding:'UTF-8',modified:0},recent}
    }
    let path: string
    switch (request.kind) {
      case 'picker': {
        const result = await dialog.showOpenDialog(win, {
          title:'打开文档', properties:['openFile'], filters:[{name:'Markdown 与文本文件', extensions}]
        })
        if (result.canceled) return null
        path = result.filePaths[0]
        break
      }
      case 'drop': path = request.path; break
      case 'link': path = linkedPath(current,request.path); break
      case 'path':
        if (!allowed.has(request.path) && !await folders.allowsFile(request.path)) throw new Error('请重新选择此文件')
        path = request.path
        break
      default: return null
    }
    if ((request.kind === 'drop' || request.kind === 'path') && (await stat(path).catch(()=>null))?.isDirectory()) {
      const added = await folders.add([path])
      savePaths('folders',folders.paths())
      return {folders:added}
    }
    const {file,version}=await readSnapshot(path)
    if (!win || serial !== revision || writing.active()) return null
    remember(path,version)
    return {file,recent}
  } catch (error) {
    if (serial !== revision) return null
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') return {error:'找不到文件，可能已被移动或删除'}
    if (code === 'EACCES' || code === 'EPERM') return {error:'没有读取权限，请检查文件权限后重试'}
    return {error:code ? '无法读取文件，请重新选择' : (error as Error).message}
  }
}

async function output(pdf: boolean) {
  const target = win
  if (!target) return ''
  const serial = revision
  try {
    if (!pdf) {
      return await new Promise<string>(resolve => {
        target.webContents.print({printBackground:true}, (ok, reason) =>
          resolve(ok || /cancel/i.test(reason) ? '' : '打印失败，请检查打印设置'))
      })
    }
    const result = await dialog.showSaveDialog(target, {
      title:'导出 PDF', defaultPath:(current ? parse(current).name : '快速入门')+'.pdf',
      filters:[{name:'PDF',extensions:['pdf']}]
    })
    if (result.canceled || !result.filePath) return ''
    if (extname(result.filePath).toLowerCase() !== '.pdf') return '请使用 .pdf 扩展名'
    if (serial !== revision) return '文档已更新，请重新导出'
    const data = await target.webContents.printToPDF({
      printBackground:true, pageSize:'A4', generateDocumentOutline:true, generateTaggedPDF:true
    })
    await writeFile(result.filePath,data)
    return 'PDF 已导出'
  } catch { return '输出失败，请检查文件权限或打印设置' }
}

function registerBridge() {
  let editMenu=false
  writing=writingBridge({
    window:()=>win,current:()=>current,allowed:path=>allowed.has(path),
    folder:path=>folders.allowsScope(path),
    update(){
      updateTitle()
      const active=!!writing.active()
      if(editMenu!==active) {
        revision++
        editMenu=active
        menu()
      }
    },
    saved(path) {
      searches.dispose()
      remember(path)
      savePaths('active',[path])
      send({folderChanged:parse(path).dir,structure:true})
    }
  })
  ipcMain.on('close-document',()=>{
    if(writing.active()) return
    revision++
    watch('')
    savePaths('active',[])
  })
  ipcMain.on('home',(_,shown)=>{homeVisible=shown===true;updateTitle()})
  ipcMain.handle('installed-fonts',installedFonts)
  ipcMain.on('cancel-search',()=>searches.cancel())
  ipcMain.on('clear-search',()=>searches.dispose())
  ipcMain.handle('search',(_,query:string,body:boolean,paths:string[],options?:SearchOptions)=>{
    if (typeof query !== 'string' || !Array.isArray(paths)) return []
    const scope=options?.scope
    if(scope && !folders.allowsScope(scope)) return []
    // A scoped query must not leak matching files from other tabs or history.
    const known=scope ? [] : [...new Set([...recent,...paths.filter(p=>allowed.has(p))])]
    return searches.run(scope?[scope]:folders.paths(),known,query,body,options?.allWords===true)
  })
  ipcMain.handle('peek',async (_,path:string,link:boolean,base?:string,preview:boolean|'quick'=false)=>{
    try {
      if(base && !allowed.has(base)) return null
      const target = link ? linkedPath(base||current,path) : path
      if (!allowed.has(target) && !await folders.allowsFile(target)) {
        if (!link || (!base && parse(target).dir!==parse(current).dir) ||
            await realpath(target)!==target) return null
      }
      const doc = await readDocument(target,Boolean(preview))
      if(preview===true) return {name:doc.name,...summary(doc.text)}
      if (!link || base) allowed.add(target)
      return doc
    } catch { return null }
  })
  ipcMain.on('session',(_,paths:string[],open:string[]=[])=>{
    if (!Array.isArray(paths)) return
    const roots=folders.paths()
    const saved = paths.filter(p=>allowed.has(p) || roots.includes(p))
    for (const p of saved) allowed.add(p)
    openFiles=Array.isArray(open)?open.filter(p=>allowed.has(p)):[]
    trackRenames()
    savePaths('library',saved)
    savePaths('active',[current])
  })
  ipcMain.handle('editor',(_,name:string)=>{
    if (!current || process.platform!=='darwin' || !['VSCode','Cursor','TextEdit','Typora'].includes(name)) return false
    return new Promise(resolve=>execFile('/usr/bin/open',['-a',name==='VSCode'?'Visual Studio Code':name,current],err=>resolve(!err)))
  })
  ipcMain.on('share',()=>{
    if (current && win && process.platform==='darwin') new ShareMenu({filePaths:[current]}).popup({window:win})
  })
  ipcMain.handle('export-page',(_,format,html)=>win && exportPage(win,current,format,html))
  ipcMain.handle('export-card',(_,png)=>win ? exportCard(win,png) : {saved:false})
  ipcMain.handle('export-notes',(_,markdown)=>win ? exportNotes(win,markdown) : '')
  const filters=[{name:'墨阅阅读备份',extensions:['json']}]
  ipcMain.handle('save-backup',async(_,json:string)=>{
    if(!win || writing.active()) return null
    try {
      const date=new Date().toISOString().slice(0,19).replace(/:/g,'-')
      const {canceled,filePath}=await dialog.showSaveDialog(win,{
        title:'导出阅读备份',defaultPath:'墨阅阅读备份-'+date+'.json',filters
      })
      if(canceled || !filePath) return null
      await saveBackup(filePath,json)
      return {saved:true}
    } catch(error) {
      if((error as NodeJS.ErrnoException).code==='EEXIST') return {error:'文件已存在，请换一个新名称'}
      return {error:error instanceof Error && !('code' in error)?error.message:'未能保存备份，请检查保存位置'}
    }
  })
  ipcMain.handle('read-backup',async()=>{
    if(!win || writing.active()) return null
    try {
      const {canceled,filePaths}=await dialog.showOpenDialog(win,{title:'选择阅读备份',properties:['openFile'],filters})
      if(canceled || !filePaths.length) return null
      return {name:parse(filePaths[0]).base,json:await readBackup(filePaths[0])}
    } catch(error) {
      return {error:error instanceof Error && !('code' in error)?error.message:'未能读取备份，请检查文件和读取权限'}
    }
  })
  ipcMain.handle('translate',(_,text,lang,local)=>translate(text,lang,local))

  ipcMain.handle('start', async (_,restore:boolean) => {
    closeReference()
    // A renderer reload invalidates the old token. Finish any in-flight
    // checkpoint before deciding whether to restore the interrupted edit.
    const recovery=await writing.restart()
    ready = true
    const path = pending
    pending = ''
    if (path) allowed.add(path)
    if (path) return {path,explicit:true,recent,recovery}
    if (!restore) return {path:null,explicit:false,recent,recovery}
    try {
      const [active]=JSON.parse(readFileSync(stateFile('active'),'utf8'))
      if (active==='' || allowed.has(active)) return {path:active,explicit:false,recent,recovery}
    } catch { /* Profiles from previous versions use the most recent file. */ }
    return {path:recent[0] || null,explicit:false,recent,recovery}
  })
  ipcMain.on('mounted',() => {
    if (deferred) send({command:deferred})
    deferred = undefined
  })
  ipcMain.handle('roots',() => folders.paths())
  ipcMain.handle('change-file',async(_,path:string,name:string|null)=>{
    if(writing.active()) return {error:'请先结束编辑'}
    try {
      const next=await changeFile(folders,path,name,p=>shell.trashItem(p))
      allowed.delete(path)
      if(next) allowed.add(next)
      if(current===path) watch(next)
      openFiles=openFiles.map(p=>p===path?next:p).filter(Boolean)
      trackRenames()
      recent=[...new Set(recent.map(p=>p===path?next:p).filter(Boolean))]
      savePaths('history',recent)
      searches.dispose()
      return {path:next,recent}
    } catch(error) {
      return {error:error instanceof Error && !('code' in error)?error.message:'操作失败，请检查文件和文件夹权限'}
    }
  })
  ipcMain.handle('list-folder',(_,path:string,details:boolean)=>folders.list(path,details===true))
  ipcMain.handle('folder-counts',(_,enabled:boolean)=>folders.counts(enabled===true))
  ipcMain.on('visible-folders',(_,paths:string[])=>{
    visibleFolders=paths
    folders.keepVisible(paths)
    trackRenames()
  })
  ipcMain.on('close-folder',(_,root:string)=>{
    searches.dispose()
    folders.remove(root)
    savePaths('folders',folders.paths())
  })
  ipcMain.handle('open', (_, request) => openDocument(request))
  ipcMain.handle('open-reference',(_,path:string,link?:string)=>openReference(path,link))
  ipcMain.handle('read-comparison',async()=>{
    if(!win || writing.active()) return null
    try {
      const result=await dialog.showOpenDialog(win,{
        title:'选择要对比的文档',properties:['openFile'],filters:[{name:'Markdown 与文本文件',extensions}]
      })
      if(result.canceled || !result.filePaths.length) return null
      // A one-time comparison is not a file-open grant or a session entry.
      return await readDocument(result.filePaths[0])
    } catch(error) {
      return {error:error instanceof Error && !('code' in error)?error.message:'无法读取对比文档，请检查文件和读取权限'}
    }
  })
  ipcMain.on('close-reference',()=>{closeReference();trackRenames()})
  ipcMain.handle('remove', (_, path?:string) => {
    recent = path ? recent.filter(p => p !== path) : []
    savePaths('history',recent)
    return recent
  })
  ipcMain.handle('image', (_, path:string, src:string) =>
    (path === current || allowed.has(path) && isDocument(path)) ? readImage(path,src).catch(() => null) : null)
  ipcMain.handle('external',async (_,url:string) => {
    if (!safeExternal(url)) return false
    try { await shell.openExternal(url); return true } catch { return false }
  })
  ipcMain.handle('copy', (_,text) => {
    if(typeof text!=='string') return false
    try { clipboard.writeText(text);return true } catch { return false }
  })
  ipcMain.on('reveal',() => { if (current) shell.showItemInFolder(current) })
  ipcMain.handle('output', (_,pdf) => output(pdf))
}

function menu() {
  type Item = MenuItemConstructorOptions
  const item = (label:string, command:Command, accelerator?:string): Item =>
    ({label,accelerator,click:() => {
      showWindow()
      if (ready) send({command})
      else deferred = command
    }})
  const sep: Item = {type:'separator'}
  const editing=!!writing?.active()
  const items: Item[] = [
    {label:'墨阅',submenu:[{role:'about',label:'关于墨阅'},item('设置…','settings','CmdOrCtrl+,'),sep,
      {role:'services',label:'服务'},sep,{role:'hide',label:'隐藏墨阅'},{role:'hideOthers',label:'隐藏其他'},
      {role:'unhide',label:'显示全部'},sep,{role:'quit',label:'退出墨阅'}]},
    {label:'文件',submenu:[item('新建 Markdown','new','CmdOrCtrl+N'),item('打开文件…','open','CmdOrCtrl+O'),
      item('打开文件夹…','folder','CmdOrCtrl+Alt+O'),item('最近打开','recent','CmdOrCtrl+Shift+O'),
      item('快速打开…','quick','CmdOrCtrl+K'),item('搜索全部文档…','global','CmdOrCtrl+Shift+K'),
      item('关闭标签页','closeTab','CmdOrCtrl+W'),item('重新打开关闭的标签页','reopen','CmdOrCtrl+Shift+T'),
      item('在 Finder 中显示','reveal','CmdOrCtrl+Shift+R'),item('重新载入','reload','CmdOrCtrl+R'),
      sep,item('导出 PDF…','pdf','CmdOrCtrl+Shift+E'),item('打印…','print','CmdOrCtrl+P'),sep,{role:'close',label:'关闭窗口',accelerator:'CmdOrCtrl+Shift+W'}]},
    {label:'编辑',submenu:[item('编辑当前文档','edit','CmdOrCtrl+E'),sep,{role:'undo',label:'撤销'},{role:'redo',label:'重做'},sep,{role:'cut',label:'剪切'},
      {role:'copy',label:'拷贝'}, {role:'paste',label:'粘贴'}, {role:'selectAll',label:'全选'},sep,
      item('查找…','find','CmdOrCtrl+F'), item('查找下一个','next','CmdOrCtrl+G'),item('查找上一个','prev','CmdOrCtrl+Shift+G')]},
    {label:'显示',submenu:[item('切换侧边栏','sidebar','CmdOrCtrl+\\'),item('专注阅读','focus','CmdOrCtrl+Shift+F'),
      item('分栏对照','split','CmdOrCtrl+Alt+S'),item('对比文档差异…','diff'),item('添加书签','bookmark','CmdOrCtrl+D'),
      item('书签与批注','notes','CmdOrCtrl+Shift+M'),item('切换源码','source','CmdOrCtrl+/'),item('阅读样式','appearance','CmdOrCtrl+T'),sep,
      item('放大文字','larger','CmdOrCtrl+='),item('缩小文字','smaller','CmdOrCtrl+-'),
      item('实际大小','resetSize','CmdOrCtrl+0'),sep,{role:'togglefullscreen',label:'切换全屏'}]},
    {label:'前往',submenu:[item('阅读主页','home','CmdOrCtrl+Shift+H'),item('加入或移出稍后阅读','later','CmdOrCtrl+Shift+L'),sep,
      item('后退','back','CmdOrCtrl+['),item('前进','forward','CmdOrCtrl+]'),item('回到顶部','top','CmdOrCtrl+Up')]},
    {label:'窗口',role:'windowMenu'},
    {label:'帮助',role:'help',submenu:[item('快速入门','guide')]}
  ]
  if(editing) {
    items[1].submenu=[
      item('新建 Markdown','new','CmdOrCtrl+N'),item('打开文件…','open','CmdOrCtrl+O'),sep,
      item('保存','save','CmdOrCtrl+S'),item('另存为…','saveAs','CmdOrCtrl+Shift+S'),sep,
      item('结束编辑','closeTab','CmdOrCtrl+W'),
      {role:'close',label:'关闭窗口',accelerator:'CmdOrCtrl+Shift+W'}
    ]
    items[2].submenu=[
      item('撤销','undo','CmdOrCtrl+Z'),item('重做','redo','CmdOrCtrl+Shift+Z'),sep,
      {role:'cut',label:'剪切'},{role:'copy',label:'拷贝'},{role:'paste',label:'粘贴'},
      {role:'selectAll',label:'全选'},sep,item('查找…','find','CmdOrCtrl+F'),
      item('查找与替换…','replace','CmdOrCtrl+Alt+F'),item('查找下一个','next','CmdOrCtrl+G'),
      item('查找上一个','prev','CmdOrCtrl+Shift+G')
    ]
    items[3].submenu=[
      item('回到阅读','edit','CmdOrCtrl+E'),item('切换预览','split','CmdOrCtrl+Alt+S'),sep,
      item('放大文字','larger','CmdOrCtrl+='),item('缩小文字','smaller','CmdOrCtrl+-'),
      item('实际大小','resetSize','CmdOrCtrl+0'),sep,{role:'togglefullscreen',label:'切换全屏'}
    ]
    items.splice(4,1)
  }
  Menu.setApplicationMenu(Menu.buildFromTemplate(items))
}

function showWindow() {
  if (win) {
    if (win.isMinimized()) win.restore()
    win.show()
    return
  }
  win = new BrowserWindow({
    ...windowBounds(stateFile('window')),minWidth:660,minHeight:460,show:false,
    title:'墨阅',titleBarStyle:'hidden',trafficLightPosition:{x:18,y:20},
    backgroundColor:nativeTheme.shouldUseDarkColors ? '#1d201f' : '#ffffff',
    webPreferences:{preload:join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,
      nodeIntegration:false,webviewTag:false,spellcheck:false}
  })
  win.setMenuBarVisibility(false)
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}))
  win.webContents.on('will-navigate', e => e.preventDefault())
  win.webContents.on('will-attach-webview',e => e.preventDefault())
  let lastRestart=0
  win.webContents.on('render-process-gone',(_event,details)=>{
    const editing=!!writing.active()
    writing.detach()
    ready=false
    updateTitle()
    menu()
    if(editing && details.reason!=='clean-exit' && Date.now()-lastRestart>30000) {
      lastRestart=Date.now()
      win?.webContents.reload()
    }
  })
  win.webContents.on('context-menu',(_,params) => {
    const items: MenuItemConstructorOptions[] = []
    if (params.isEditable && params.selectionText) items.push({role:'cut',label:'剪切'})
    if (params.selectionText) items.push({role:'copy',label:'拷贝'})
    if (params.isEditable) items.push({role:'paste',label:'粘贴'})
    if (params.linkURL && safeExternal(params.linkURL)) items.push({label:'拷贝链接',click:() => clipboard.writeText(params.linkURL)})
    if (params.hasImageContents) items.push({label:'拷贝图片',click:() => win?.webContents.copyImageAt(params.x,params.y)})
    if (items.length) Menu.buildFromTemplate(items).popup()
  })
  win.on('page-title-updated',e => e.preventDefault())
  win.once('ready-to-show',() => win?.show())
  win.on('close',event=>{
    if(writing.active() && !win?.webContents.isCrashed()) {
      event.preventDefault()
      send({command:'closeWindow'})
      return
    }
    try { if(win) writeFileSync(stateFile('window'),JSON.stringify(win.getNormalBounds()),{mode:0o600}) } catch { /* Read-only profile. */ }
  })
  win.on('focus',()=>renames.refresh())
  win.on('closed',() => {
    visibleFolders=openFiles=[]
    renames.track(new Set())
    writing.detach()
    stopWatching?.()
    stopWatching=undefined
    closeReference()
    revision++
    searches.dispose()
    void folders.counts(false)
    folders.keepVisible([])
    current = ''
    homeVisible=false
    win = null
    ready = false
    deferred = undefined
  })
  void win.loadFile(join(__dirname,'..','index.html'))
}

app.on('before-quit',event=>{
  if(win && writing?.active() && !win.webContents.isCrashed()) {
    event.preventDefault()
    send({command:'quit'})
  }
})
function receive(path:string) {
  allowed.add(path)
  if (ready) send({path})
  else pending = path
  if (app.isReady()) showWindow()
}
app.on('open-file',(event,path) => {
  event.preventDefault()
  receive(path)
})
app.on('second-instance',(_event,_args,_cwd,data)=>{
  const path=(data as {path?:unknown})?.path
  if(typeof path==='string' && isAbsolute(path)) receive(path)
  else if(app.isReady()) showWindow()
})
if(!primary) app.quit()
else app.whenReady().then(() => {
  try { recent = recentFiles(JSON.parse(readFileSync(stateFile(),'utf8'))) } catch { recent = [] }
  let stored:unknown = []
  try { stored = JSON.parse(readFileSync(stateFile('folders'),'utf8')) } catch { /* First launch. */ }
  folders = new Folders(stored,(path,structure)=>send({folderChanged:path,structure}))
  try {
    const saved = JSON.parse(readFileSync(stateFile('library'),'utf8'))
    for (const p of saved) if (typeof p==='string' && isAbsolute(p)) allowed.add(p)
  } catch { /* First launch. */ }
  for (const path of recent) allowed.add(path)
  session.defaultSession.setPermissionRequestHandler((_wc,_perm,callback) => callback(false))
  session.defaultSession.setPermissionCheckHandler(() => false)
  registerBridge()
  menu()
  showWindow()
  app.on('activate',showWindow)
})
app.on('window-all-closed',() => { if (process.platform !== 'darwin') app.quit() })
