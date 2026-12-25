import { watch, type FSWatcher } from 'node:fs'
import { readdir, realpath, stat } from 'node:fs/promises'
import { extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { markdownExtensions, type DirectoryResult, type FolderEntry } from './shared'

const collator = new Intl.Collator('zh-Hans-CN', {numeric:true,sensitivity:'base'})
export const isMarkdown = (path:string) => markdownExtensions.includes(extname(path).slice(1).toLowerCase())
const bundle = /\.(app|framework|bundle|photoslibrary|rtfd|pages|numbers|key|xcodeproj|xcworkspace)$/i

// Read one level at a time. Do not follow child symlinks or enter macOS packages.
export async function folderEntries(path:string):Promise<FolderEntry[]> {
  const children = await readdir(path,{withFileTypes:true})
  const entries:FolderEntry[] = []
  for (const child of children) {
    const directory = child.isDirectory()
    if (directory ? child.name.startsWith('.') || bundle.test(child.name) :
      !child.isFile() || !isMarkdown(child.name)) continue
    entries.push({path:join(path,child.name), name:child.name, directory})
  }
  return entries.sort((a,b) => Number(b.directory)-Number(a.directory) || collator.compare(a.name,b.name) ||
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

  constructor(saved:unknown, private changed:(path:string)=>void) {
    if (Array.isArray(saved)) for (const path of saved) {
      if (typeof path === 'string' && isAbsolute(path)) this.roots.add(resolve(path))
    }
  }
  paths() {return [...this.roots]}

  async add(selected:string[]) {
    const paths = await Promise.all(selected.map(async path => {
      if (!isAbsolute(path)) throw new Error('请选择文件夹')
      const canonical = await realpath(path)
      if (!(await stat(canonical)).isDirectory()) throw new Error('请选择文件夹')
      return canonical
    }))
    for (const path of paths) this.roots.add(path)
    return [...new Set(paths)]
  }

  remove(root:string) {
    this.roots.delete(root)
    for (const path of this.watches.keys()) if (!this.contains(path)) this.stop(path)
  }

  private contains(path:string) {
    return typeof path === 'string' && isAbsolute(path) && this.paths().some(root=>inside(root,path))
  }

  async allowsFile(path:string) {
    return this.contains(path) && isMarkdown(path) && await realpath(path) === path
  }

  async list(path:string):Promise<DirectoryResult> {
    try {
      if (!this.contains(path) || await realpath(path) !== path)
        return {error:'请重新打开此文件夹'}
      if (!this.watches.has(path) && this.contains(path)) this.subscribe(path)
      return {entries:await folderEntries(path)}
    } catch (e) {
      this.stop(path)
      const code = (e as NodeJS.ErrnoException).code
      if (code === 'ENOENT' || code === 'ENOTDIR') return {error:'文件夹已移动或删除'}
      return {error:'无法访问，请检查文件夹权限'}
    }
  }

  private subscribe(path:string) {
    try {
      const watcher = watch(path,{persistent:false}, (event,name) => {
        if (event === 'change' && name && !isMarkdown(name)) return
        clearTimeout(this.timers.get(path))
        this.timers.set(path,setTimeout(()=>{
          this.timers.delete(path)
          this.changed(path)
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

  keepVisible(paths:string[]) {
    const visible = new Set(paths)
    for (const path of this.watches.keys()) if (!visible.has(path)) this.stop(path)
  }
}
