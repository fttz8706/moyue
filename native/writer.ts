import {t} from '../shared/i18n'
import { constants } from 'node:fs'
import { access, copyFile, link, lstat, open, realpath, rename, unlink, type FileHandle } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { decodeText, documentLimitMiB } from './files'
import { isMarkdown } from './folders'
import type { EditError, EditFile } from './shared'

const limit = documentLimitMiB * 1024 * 1024
const oversized =()=>t('文档超过 {0} MB，无法保存。请精简内容后重试',documentLimitMiB)
const changed =()=>t('磁盘文件已更改、移动或删除。请另存为新文件，以保留两个版本')
const invalid =()=>t('请选择 Markdown 文件')
const readonly =()=>t('文件只读或没有写入权限，请另存为新文件')
const linked =()=>t('为保护链接指向的文件，请另存为新文件')
const code = (err:unknown)=>(err as NodeJS.ErrnoException)?.code
const hash = (bytes:Buffer)=>createHash('sha256').update(bytes).digest('hex')
const eol = {LF:'\n',CRLF:'\r\n',CR:'\r'}
const utf8Mark = Buffer.from([0xef,0xbb,0xbf])
const cp = promisify(execFile)
export type Identity = {target:string,hash:string}
export type Source = {file:EditFile,base:Identity|null}

class Conflict extends Error {}
export function writingError(error:unknown):EditError {
  if (error instanceof Conflict) return {error:error.message,conflict:true}
  switch (code(error)) {
    case 'ENOSPC': case 'EDQUOT': return {error:t('磁盘空间不足，请释放空间或另存到其他位置')}
    case 'EROFS': case 'EPERM': case 'EACCES': return {error:readonly()}
    case 'EEXIST': return {error:t('同名文件已存在，请换一个文件名')}
    case 'ENOENT': case 'ENOTDIR': return {error:t('找不到文件或文件夹，请检查路径后重试')}
    case 'ENAMETOOLONG': return {error:t('文件名过长，请缩短后重试')}
    default: return {error:!code(error) && error instanceof Error ? error.message : t('操作失败，请检查磁盘和文件权限')}
  }
}

export function blank(folder=''):Source {
  return {file:{path:'',name:t('未命名.md'),folder,encoding:'UTF-8',bom:false,ending:'LF',mixed:false},base:null}
}

function lineFormat(text:string) {
  const counts={LF:0,CRLF:0,CR:0}
  for(let i=0;i<text.length;i++) {
    if(text.charCodeAt(i)===10) counts.LF++
    else if (text.charCodeAt(i)===13) {
      if(text.charCodeAt(i+1)===10) {i++;counts.CRLF++}
      else counts.CR++
    }
  }
  const all = Object.keys(counts) as EditFile['ending'][]
  const ending = all.reduce((a,b)=>counts[b]>counts[a]?b:a)
  return {ending,mixed:all.filter(key=>counts[key]).length>1}
}

// Open the exact bytes being edited. Tracking a digest also catches same-size
// rewrites and editors that preserve the modification date.
async function snapshot(path:string) {
  if(!isAbsolute(path) || !isMarkdown(path)) throw new Error(invalid())
  const target=await realpath(path)
  const handle=await open(path,constants.O_RDONLY|constants.O_NONBLOCK)
  try {
    const info=await handle.stat()
    if(!info.isFile()) throw new Error(invalid())
    if(info.size>limit) throw new Error(oversized())
    const bytes=await handle.readFile()
    const after=await handle.stat()
    if(bytes.length!==info.size || info.ctimeMs!==after.ctimeMs) throw new Conflict(changed())
    return {bytes,base:{target,hash:hash(bytes)},info}
  } finally {await handle.close()}
}

export async function openSource(path:string) {
  const {bytes,base}=await snapshot(path)
  const {text,encoding}=decodeText(bytes)
  const bom=encoding.startsWith('UTF-16') || bytes.subarray(0,3).equals(utf8Mark)
  const file:EditFile={path,folder:dirname(path),name:basename(path),encoding,bom,...lineFormat(text)}
  return {file,base,text:text.replace(/\r\n?/g,'\n')}
}

export function sameFile(a:Identity|null,b:Identity|null) {
  return a?.hash===b?.hash && a?.target===b?.target
}

export async function hasChanged({file,base}:Source) {
  if(!file.path) return false
  try {return !sameFile(base,(await snapshot(file.path)).base)}
  catch {return true}
}

async function encode(text:string,file:EditFile) {
  if(typeof text!=='string' || !text.isWellFormed() || text.includes('\0') || text.includes('\r'))
    throw new Error(t('文档含有无效字符，无法安全保存'))
  if(text.length>limit) throw new Error(oversized())
  if(file.ending!=='LF') text=text.replaceAll('\n',eol[file.ending])
  let bytes:Buffer
  if(file.encoding==='GB18030') {
    const {encode}=await import('iconv-lite')
    bytes=encode(text,'gb18030')
  } else if(file.encoding==='UTF-16LE' || file.encoding==='UTF-16BE') {
    bytes=Buffer.from('\ufeff'+text,'utf16le')
    if(file.encoding==='UTF-16BE') bytes.swap16()
  } else bytes=Buffer.from((file.bom?'\ufeff':'')+text)
  if(bytes.length>limit) throw new Error(oversized())
  // Reject ambiguous legacy encodings and any transformation that our reader
  // would decode differently. Never silently replace characters with '?'.
  if(decodeText(bytes).text!==text) throw new Error(t('原编码无法完整保留文字，请另存为 UTF-8 文件'))
  return bytes
}

export function markdownPath(path:string) {
  if(!isAbsolute(path)) throw new Error(invalid())
  if(!extname(path)) path+='.md'
  if(!isMarkdown(path)) throw new Error(t('请使用 .md 或 .markdown 等 Markdown 扩展名'))
  return path
}

async function writable(source:Source) {
  const path=source.file.path
  if(!source.base) throw new Conflict(changed())
  try {
    const entry=await lstat(path)
    if(entry.isSymbolicLink() || entry.nlink!==1) throw new Conflict(linked())
    if(!entry.isFile()) throw new Conflict(changed())
    const {base,info}=await snapshot(path)
    if(!sameFile(source.base,base) || info.ino!==entry.ino || info.dev!==entry.dev) throw new Conflict(changed())
    if(!(info.mode&0o222) || info.mode&0o7000 || (process.getuid && info.uid!==process.getuid()))
      throw new Conflict(readonly())
    await access(path,constants.W_OK)
    return info
  } catch(error) {
    if(['ENOENT','ENOTDIR','ELOOP'].includes(code(error)||'') ||
      (error instanceof Error && error.message===oversized())) throw new Conflict(changed())
    throw error
  }
}

async function syncDirectory(path:string) {
  // Some removable and network file systems do not support directory fsync.
  try {
    const dir=await open(dirname(path),'r')
    try {await dir.sync()} finally {await dir.close()}
  } catch { /* The file has already been committed. */ }
}

async function installNew(tmp:string,path:string) {
  // link is atomic and fails if the target appeared while the dialog was open.
  try {await link(tmp,path)}
  catch(error) {
    if(!['ENOTSUP','EOPNOTSUPP','EPERM','ENOSYS'].includes(code(error)||'')) throw error
    // FAT-like volumes lack hard links. Keep the same no-clobber guarantee.
    await copyFile(tmp,path,constants.COPYFILE_EXCL)
    const handle=await open(path,'r')
    try {await handle.sync()} finally {await handle.close()}
  }
}

async function stage(path:string,bytes:Buffer,commit:(tmp:string)=>Promise<void>,prepare?:(tmp:string,handle:FileHandle)=>Promise<void>) {
  const tmp=join(dirname(path),'.moyue-'+randomUUID()+'.tmp')
  const handle=await open(tmp,'wx',0o600)
  try {
    try {
      if(prepare) await prepare(tmp,handle)
      await handle.writeFile(bytes)
      await handle.sync()
      const ours=await handle.stat()
      const actual=await lstat(tmp)
      if(ours.ino!==actual.ino || ours.dev!==actual.dev || !actual.isFile() || actual.nlink!==1)
        throw new Error(t('临时文件异常，请重试'))
    } finally {await handle.close()}
    await commit(tmp)
  } finally {await unlink(tmp).catch(()=>{})}
  await syncDirectory(path)
}

// A destination is supplied only by the native save dialog. Save As always
// creates a separate UTF-8 file and never replaces an existing document.
export async function saveSource(source:Source,text:string,destination?:string):Promise<Source> {
  const copy=destination!==undefined
  const path=copy?markdownPath(destination):source.file.path
  if(!path || !isMarkdown(path) || !isAbsolute(path)) throw new Error(invalid())
  const file:EditFile={...source.file,path,name:basename(path),folder:dirname(path),mixed:false,
    ...(copy?{encoding:'UTF-8',bom:false}:{})}
  const bytes=await encode(text,file)
  const folder=await realpath(file.folder).catch(error=>{
    if(!copy && code(error)==='ENOENT') throw new Conflict(changed())
    throw error
  })
  if(copy) {
    await stage(path,bytes,tmp=>installNew(tmp,path))
  } else {
    const original=await writable(source)
    await stage(path,bytes,async tmp=>{
      // Recheck *after* flushing the temporary file, immediately before rename.
      const latest=await writable(source)
      if(latest.dev!==original.dev || latest.ino!==original.ino || latest.ctimeMs!==original.ctimeMs)
        throw new Conflict(changed())
      await rename(tmp,path)
    },async (tmp,handle)=>{
      // macOS cp -p also carries Finder tags, ACLs and extended attributes.
      if(process.platform==='darwin') {
        await cp('/bin/cp',['-p',path,tmp])
        await handle.truncate(0)
      }
      await handle.chmod(original.mode&0o777)
    })
  }
  // APFS may normalize a newly created name to a different Unicode spelling.
  const target=await realpath(path).catch(()=>join(folder,file.name))
  return {file,base:{target,hash:hash(bytes)}}
}

export type Draft = {path:string,folder:string,base:Identity|null,text:string,cursor:number,draftName?:string}
export class DraftStore {
  constructor(readonly path:string) {}
  async put(draft:Draft) {
    if(typeof draft.text!=='string' || draft.text.length>limit*2) throw new Error(t('内容过长，未能写入本机草稿'))
    await stage(this.path,Buffer.from(JSON.stringify(draft)),tmp=>rename(tmp,this.path))
  }
  async clear() {
    await unlink(this.path).catch(error=>{if(code(error)!=='ENOENT') throw error})
  }
  async read():Promise<Draft|null> {
    try {
      const file=await open(this.path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK)
      try {
        const info=await file.stat()
        if(!info.isFile() || info.size>limit*12+65536) throw new Error(t('草稿文件异常'))
        const d=JSON.parse(await file.readFile('utf8'))
        if(typeof d?.text!=='string' || d.text.length>limit*2 || typeof d.path!=='string' ||
          typeof d.folder!=='string' || d.folder && !isAbsolute(d.folder) ||
          d.path && (!isAbsolute(d.path) || !isMarkdown(d.path) || typeof d.base?.hash!=='string' ||
            typeof d.base?.target!=='string')) throw new Error(t('草稿格式异常'))
        return {path:d.path,folder:d.folder,text:d.text,base:d.path?d.base:null,
          ...(!d.path && typeof d.draftName==='string'?{draftName:d.draftName.slice(0,255)}:{}),
          cursor:Number.isSafeInteger(d.cursor)?Math.max(0,Math.min(d.text.length,d.cursor)):0}
      } finally {await file.close()}
    } catch(error) {
      if(code(error)==='ENOENT') return null
      throw new Error(t('无法读取上次草稿，已保留原文件'))
    }
  }
}
