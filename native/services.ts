import {t} from '../shared/i18n'
import {BrowserWindow,dialog,screen} from 'electron'
import {extname,parse,join} from 'node:path'
import {readFileSync} from 'node:fs'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'

export function windowBounds(file:string) {
  try {
    const {x,y,width,height} = JSON.parse(readFileSync(file,'utf8'))
    if ([x,y,width,height].every(Number.isInteger) && width>=660 && height>=460) {
      const area = screen.getDisplayMatching({x,y,width,height}).workArea
      const w = Math.min(width,area.width), h = Math.min(height,area.height)
      return {width:w,height:h,x:Math.max(area.x,Math.min(x,area.x+area.width-w)),y:Math.max(area.y,Math.min(y,area.y+area.height-h))}
    }
  } catch { /* Use centered dimensions on first launch. */ }
  return {width:1220,height:860}
}

export async function exportNotes(win:BrowserWindow,markdown:string) {
  if(typeof markdown!=='string'||!markdown.trim()||markdown.length>20_000_000) return t('请选择需要导出的批注')
  try {
    const {canceled,filePath}=await dialog.showSaveDialog(win,{
      title:t('导出书签与批注'), defaultPath:t('墨阅摘录.md'),
      filters:[{name:'Markdown',extensions:['md']}]
    })
    if(canceled || !filePath) return ''
    if(extname(filePath).toLowerCase()!=='.md') return t('请使用 .md 扩展名')
    // Exports share the extension of the source material. Never replace an
    // existing note or follow a symlink, even if the system dialog allows it.
    await writeFile(filePath,markdown,{flag:'wx',mode:0o600})
    return t('已导出 Markdown 摘录')
  } catch(error) {
    return (error as NodeJS.ErrnoException).code==='EEXIST' ? t('文件已存在，请选一个新名称'):t('无法导出，请检查保存位置')
  }
}

export async function exportPage(win:BrowserWindow,path:string,format:string,html:string) {
  if (!['html','png'].includes(format) || typeof html!=='string' || html.length>120_000_000) return t('文档过大，建议导出 PDF')
  try {
    const {canceled,filePath} = await dialog.showSaveDialog(win,{
      title:format==='html'?t('导出网页'):t('保存长图'),defaultPath:(path ? parse(path).name : t('快速入门'))+'.'+format,
      filters:[{name:format.toUpperCase(),extensions:[format]}]
    })
    if (canceled || !filePath) return ''
    if (extname(filePath).toLowerCase()!=='.'+format) return t('请使用 .{0} 扩展名',format)
    if (format==='html') {
      await writeFile(filePath,html)
      return t('网页已导出')
    }
    const dir = await mkdtemp(join(tmpdir(),'moyue-'))
    let page:BrowserWindow | undefined
    try {
      const file = join(dir,'print.html')
      await writeFile(file,html,{mode:0o600})
      page = new BrowserWindow({show:false,width:1120,height:750,useContentSize:true,
        webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}})
      page.webContents.setWindowOpenHandler(()=>({action:'deny'}))
      page.webContents.on('will-navigate',e=>e.preventDefault())
      await page.loadFile(file)
      const height:number = await page.webContents.executeJavaScript(
        'document.fonts.ready.then(()=>Promise.allSettled(Array.from(document.images,i=>i.decode()))).then(()=>Math.ceil(document.body.getBoundingClientRect().height))')
      if (!height || height>30000) return t('长图高度超过 30,000 像素，请改用 PDF')
      const capture = page.webContents.debugger
      capture.attach('1.3')
      await capture.sendCommand('Emulation.setDeviceMetricsOverride',{width:1120,height:750,deviceScaleFactor:1,mobile:false})
      const {data} = await capture.sendCommand('Page.captureScreenshot',{format:'png',captureBeyondViewport:true,
        clip:{x:0,y:0,width:1120,height,scale:height<=12000 ? 2 : 1}})
      const bytes = Buffer.from(data,'base64')
      if (bytes.readUInt32BE(20)<height) return t('长图未完整生成，请改用 PDF')
      await writeFile(filePath,bytes)
      return t('长图已保存')
    } finally {
      page?.destroy()
      await rm(dir,{recursive:true,force:true})
    }
  } catch { return t('导出失败，请检查文件大小与写入权限') }
}

export async function translate(text:string, lang:string, local:boolean) {
  if (typeof text!=='string' || !text.trim() || !['zh','en'].includes(lang)) return ''
  try {
    if (local && text.length<=6000) {
      const base='http://127.0.0.1:11434/api/'
      const options = {redirect:'error' as const,signal:AbortSignal.timeout(60000)}
      const {models}=await (await fetch(base+'tags',options)).json()
      const name = models.find((m:{name:string})=>!/(embed|:cloud|-cloud)/i.test(m.name))?.name
      if (!name) return ''
      const result=await fetch(base+'generate',{...options,method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({model:name,stream:false,think:false,system:'Translate the user text into '+(lang==='zh'?'Simplified Chinese':'English')+'. Return only a faithful translation.',prompt:text})})
      return (await result.json()).response?.trim() || ''
    }
    if (local || Buffer.byteLength(text)>500) return ''
    const params = new URLSearchParams({q:text,langpair:lang==='zh'?'en|zh-CN':'zh-CN|en'})
    const response = await fetch('https://api.mymemory.translated.net/get?'+params,{signal:AbortSignal.timeout(15000),redirect:'error'})
    const result = await response.json()
    return response.ok && Number(result.responseStatus)===200 ? result.responseData.translatedText : ''
  } catch { return '' }
}
