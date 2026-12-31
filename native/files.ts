import { watchFile, unwatchFile, type Stats } from 'node:fs'
import { open, realpath, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import { extensions, readingHistoryLimit, type DocumentData } from './shared'

export const documentLimitMiB=12
export const isDocument = (name: string) => extensions.includes(extname(name).slice(1).toLowerCase())
const imageExt = /\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i
export function decodeText(bytes: Buffer, partial=false) {
  let encoding = 'UTF-8'
  if (bytes[0] === 0xff && bytes[1] === 0xfe) encoding = 'UTF-16LE'
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) encoding = 'UTF-16BE'
  else if (bytes.includes(0)) throw new Error('文件含有二进制数据，无法作为文本打开')
  try {
    return { text: new TextDecoder(encoding, { fatal:true }).decode(bytes,{stream:partial}), encoding }
  } catch {
    try {
      return { text: new TextDecoder('gb18030',{fatal:true}).decode(bytes,{stream:partial}), encoding:'GB18030' }
    } catch { throw new Error('无法识别文件编码，请另存为 UTF-8 后重试') }
  }
}

async function readRegular(path: string, limit: number, preview=false) {
  const handle = await open(path, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile()) throw new Error('请选择一个文件')
    if (info.size > limit * 1024 * 1024) throw new Error('文件超过 ' + limit + ' MB，暂时无法打开')
    // A hover card only needs the first 6,000 characters. Read a bounded prefix
    // and let the decoder retain any incomplete multibyte sequence at the cut.
    if(preview && info.size>24576) {
      const bytes=Buffer.allocUnsafe(24576)
      const {bytesRead}=await handle.read(bytes,0,bytes.length,0)
      return {bytes:bytes.subarray(0,bytesRead),info,partial:true}
    }
    const bytes=await handle.readFile()
    if(bytes.length!==info.size) throw new Error('文件仍在写入，请稍后重试')
    return {bytes,info,partial:false}
  } finally { await handle.close() }
}

export async function readSnapshot(path:string,preview=false) {
  if (!isAbsolute(path) || !isDocument(path)) throw new Error('请选择 Markdown 或 TXT 文件')
  const {bytes,info,partial}=await readRegular(path,documentLimitMiB,preview)
  const file:DocumentData={path,name:basename(path),modified:info.mtimeMs,...decodeText(bytes,partial),...(partial?{truncated:true}:{})}
  return {file,version:info}
}

export async function readDocument(path:string,preview=false) {
  return (await readSnapshot(path,preview)).file
}

// watchFile starts with the current path, which can already refer to a newer
// inode than the open file handle. Check once after subscribing. Metadata
// only requests a reread; the reader compares the actual text before redraw.
export function watchDocument(path:string,changed:()=>void,opened?:Stats) {
  let active=true
  const notify=()=>{if(active) changed()}
  watchFile(path,{interval:350,persistent:false},notify)
  if(opened) void stat(path).then(now=>{
    if(now.dev!==opened.dev || now.ino!==opened.ino || now.size!==opened.size ||
       now.mtimeMs!==opened.mtimeMs || now.ctimeMs!==opened.ctimeMs) notify()
  },notify)
  return ()=>{
    active=false
    unwatchFile(path,notify)
  }
}

// Only automatically load images that resolve inside the current document's folder.
export async function readImage(document: string, src: string) {
  if (!document || !src || /^(?:[\/\\]|[\w+-]+:)/.test(src)) return null
  const file = decodeURIComponent(src.split(/[?#]/, 1)[0])
  if (!imageExt.test(file) || isAbsolute(file)) return null
  const root = await realpath(dirname(document))
  const target = await realpath(resolve(root,file))
  const rel = relative(root,target)
  if (rel.startsWith('..'+sep) || isAbsolute(rel) || !imageExt.test(target)) return null
  return (await readRegular(target, 32)).bytes
}

export function linkedPath(document: string, href: string) {
  if (!document || !href || /^(?:[\/\\]|[\w+-]+:)/.test(href)) throw new Error('不支持此链接')
  const name = decodeURIComponent(href.split(/[?#]/,1)[0])
  if (isAbsolute(name) || !isDocument(name)) throw new Error('仅支持打开相对路径的 Markdown 和 TXT 文档')
  return resolve(dirname(document), name)
}

export function safeExternal(href: string) {
  if (typeof href !== 'string' || !/^(https?:\/\/|mailto:)/i.test(href)) return false
  try {
    const url = new URL(href)
    return ['https:', 'http:', 'mailto:'].includes(url.protocol)
  } catch { return false }
}

export function recentFiles(files: unknown, add?: string) {
  const previous = Array.isArray(files) ? files.filter(p => typeof p === 'string' && isAbsolute(p) && isDocument(p)) : []
  return [...new Set(add ? [add, ...previous] : previous)].slice(0,readingHistoryLimit)
}
