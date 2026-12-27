import {t,locale} from '../shared/i18n'
import { watch, type FSWatcher } from 'node:fs'
import { readdir, realpath, stat, lstat, link, unlink, rename } from 'node:fs/promises'
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { markdownExtensions, type DirectoryResult, type FolderEntry, type FolderCounts } from './shared'

const natural={
  en:new Intl.Collator('en',{numeric:true,sensitivity:'base'}),
  'zh-CN':new Intl.Collator('zh-Hans-CN',{numeric:true,sensitivity:'base'})
}
export const isMarkdown = (path:string) => markdownExtensions.includes(extname(path).slice(1).toLowerCase())
const bundle = /\.(app|framework|bundle|photoslibrary|rtfd|pages|numbers|key|xcodeproj|xcworkspace)$/i

const skipDirectory=(name:string)=>name.startsWith('.') || bundle.test(name)
// Keep the search, listing and count rules in one place. Counts never read file contents.
async function childrenOf(path:string) {
  const children = await readdir(path,{withFileTypes:true})
  return children.filter(c=>c.isDirectory() ? !skipDirectory(c.name) : c.isFile() && isMarkdown(c.name))
}

// Only request metadata for size/date sorting. Limit concurrent operations even
// for a large folder, and stop scheduling work once its listing was superseded.
export async function folderEntries(path:string,details=false,live=()=>true):Promise<FolderEntry[]> {
  const children = await childrenOf(path)
  const entries:FolderEntry[] = []
  for (const child of children) {
    const directory = child.isDirectory()
    entries.push({path:join(path,child.name), name:child.name, directory})
  }
  if(details) {
    let next=0
    async function inspect() {
      while(next<entries.length && live()) {
        const entry=entries[next++]
        if(entry.directory) continue
        const info=await lstat(entry.path).catch(()=>null)
        if(info?.isFile()) {entry.size=info.size;entry.modified=info.mtimeMs}
      }
    }
    await Promise.all(Array.from({length:Math.min(8,entries.length)},inspect))
  }
  return entries.sort((a,b) => Number(b.directory)-Number(a.directory) || natural[locale.active].compare(a.name,b.name) ||
    a.name.localeCompare(b.name))
}

export function inside(root:string, path:string) {
  const rel = relative(root,path)
  return rel !== '..' && !rel.startsWith('..'+sep) && !isAbsolute(rel)
}

export class Folders {
  private readonly roots = new Set<string>()
  private readonly watches = new Map<string,FSWatcher>()
  private readonly timers = new Map<string,ReturnType<typeof setTimeout>>()
  private readonly listings=new Map<string,symbol>()
  private visible=new Set<string>()
  private counted=new Set<string>()
  private generation=0

  constructor(saved:unknown, private changed:(path:string,structure:boolean)=>void) {
    if (Array.isArray(saved)) for (const path of saved) {
      if (typeof path === 'string' && isAbsolute(path)) this.roots.add(resolve(path))
    }
  }
  paths() {return [...this.roots]}

  async add(selected:string[]) {
    const paths = await Promise.all(selected.map(async path => {
      if (!isAbsolute(path)) throw new Error(t('请选择文件夹'))
      const canonical = await realpath(path)
      if (!(await stat(canonical)).isDirectory()) throw new Error(t('请选择文件夹'))
      return canonical
    }))
    for (const path of paths) this.roots.add(path)
    return [...new Set(paths)]
  }

  relocate(move:(path:string)=>string) {
    this.generation++
    const roots=this.paths().map(move)
    this.roots.clear()
    for(const root of roots) this.roots.add(root)
    for(const path of this.watches.keys()) if(move(path)!==path) this.stop(path)
    for(const path of this.listings.keys()) if(move(path)!==path) this.listings.delete(path)
    this.counted.clear()
  }

  remove(root:string) {
    this.generation++
    this.roots.delete(root)
    for (const path of this.watches.keys()) if (!this.contains(path)) this.stop(path)
    for (const path of this.listings.keys()) if (!this.contains(path)) this.listings.delete(path)
  }

  private contains(path:string) {
    return typeof path === 'string' && isAbsolute(path) && this.paths().some(root=>inside(root,path))
  }

  async allowsFile(path:string) {
    return this.contains(path) && isMarkdown(path) && await realpath(path) === path
  }

  // A scoped search may only start in a listed root or a browsable descendant.
  // SearchIndex checks the resolved path again before it enters any directory.
  allowsScope(path:string) {
    return this.contains(path) && resolve(path)===path && this.paths().some(root=>
      inside(root,path) && (path===root || !relative(root,path).split(sep).some(skipDirectory)))
  }

  async list(path:string,details=false):Promise<DirectoryResult> {
    const token=Symbol()
    this.listings.set(path,token)
    try {
      if (!this.allowsScope(path) || await realpath(path) !== path || !this.contains(path))
        return {error:t('请重新打开此文件夹')}
      if (!this.watches.has(path)) this.subscribe(path)
      return {entries:await folderEntries(path,details,()=>this.listings.get(path)===token)}
    } catch (e) {
      if(this.listings.get(path)===token) this.stop(path)
      const code = (e as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') return {error:t('文件夹已移动或删除')}
      return {error:t('无法访问，请检查文件夹权限')}
    } finally {
      if(this.listings.get(path)===token) this.listings.delete(path)
    }
  }

  // Optional recursive counts. An unknown or inaccessible subtree is never
  // classified as empty. Duplicate/nested roots share a single traversal.
  async counts(enabled:boolean):Promise<FolderCounts|null> {
    const id=++this.generation
    if(!enabled) {
      this.counted.clear()
      this.prune()
      return null
    }
    const queued=new Set(this.paths()),queue=[...queued]
    const totals=new Map<string,{direct:number,children:string[]}>()
    const tracked=new Set<string>()
    let partial=false
    const visit=async(path:string)=>{
      if(await realpath(path).catch(()=>null)!==path) {partial=true;return}
      if(id!==this.generation) return
      if(tracked.size<256) {
        tracked.add(path)
        this.counted.add(path)
        if(!this.watches.has(path)) this.subscribe(path)
        if(!this.watches.has(path)) partial=true
      } else partial=true
      const entries=await childrenOf(path).catch(()=>null)
      if(!entries) {partial=true;return}
      const children:string[]=[]
      for(const child of entries) if(child.isDirectory()) {
        const dir=join(path,child.name)
        children.push(dir)
        if(!queued.has(dir)) {queued.add(dir);queue.push(dir)}
      }
      totals.set(path,{direct:entries.length-children.length,children})
    }
    for(let i=0;i<queue.length;) {
      if(id!==this.generation) return null
      const batch=queue.slice(i,i+6)
      i+=batch.length
      await Promise.all(batch.map(visit))
    }
    if(id!==this.generation) return null
    this.counted=tracked
    this.prune()
    const counts=new Map<string,number>()
    for(const path of queue.sort((a,b)=>b.length-a.length)) {
      const info=totals.get(path)
      if(info && info.children.every(p=>counts.has(p)))
        counts.set(path,info.children.reduce((sum,p)=>sum+counts.get(p)!,info.direct))
    }
    return {counts:[...counts],partial}
  }

  private subscribe(path:string) {
    try {
      // Some file systems send a rename followed by write notifications for
      // the same save. Preserve the structural change across the whole burst.
      let structure=false
      const watcher = watch(path,{persistent:false}, (event,name) => {
        if (event === 'change' && name && !isMarkdown(name)) return
        structure ||= event==='rename' || !name
        clearTimeout(this.timers.get(path))
        this.timers.set(path,setTimeout(()=>{
          this.timers.delete(path)
          this.changed(path,structure)
          structure=false
        },160))
      })
      watcher.on('error',()=>this.stop(path))
      this.watches.set(path,watcher)
    } catch { /* Manual reload remains available when filesystem notifications are unavailable. */ }
  }

  private stop(path:string) {
    this.watches.get(path)?.close()
    this.watches.delete(path)
    clearTimeout(this.timers.get(path))
    this.timers.delete(path)
  }

  private prune() {
    for (const path of this.watches.keys()) if (!this.visible.has(path) && !this.counted.has(path)) this.stop(path)
  }

  keepVisible(paths:string[]) {
    this.visible=new Set(paths)
    this.prune()
    for(const path of this.listings.keys()) if(!this.visible.has(path)) this.listings.delete(path)
  }
}

// Reserve the new name without overwriting a sibling created concurrently.
export async function changeFile(folders:Folders,path:string,name:string|null,trash:(path:string)=>Promise<void>) {
  const folder=dirname(path)
  if(!folders.allowsScope(folder) || !await folders.allowsFile(path) || !(await lstat(path)).isFile())
    throw new Error(t('请选择已打开文件夹中的 Markdown 文档'))
  if(name===null) {
    await trash(path)
    return ''
  }
  if(typeof name!=='string' || !name.trim() || /[\/\\:\x00-\x1f]/.test(name) || !isMarkdown(name))
    throw new Error(t('请输入有效的 Markdown 文件名'))
  const target=join(folder,name)
  if(target===path) return path
  try {await link(path,target)}
  catch(error) {
    if((error as NodeJS.ErrnoException).code!=='EEXIST') throw error
    // A case-only rename on a case-insensitive volume refers to the same entry.
    if(await realpath(target)===path && !(await lstat(target)).isSymbolicLink()) {
      await rename(path,target)
      return target
    }
    throw new Error(t('已有同名文件，请换一个名字'))
  }
  try {await unlink(path)}
  catch(error) {await unlink(target);throw error}
  return target
}
