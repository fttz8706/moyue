import { watch, type FSWatcher } from 'node:fs'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isDocument } from './files'

// Observe only named documents and directories, never stat an entire tree.
// A rename must preserve the file identity. Refuse links and ambiguous matches.
async function identity(path:string) {
  const info=await lstat(path,{bigint:true}).catch(()=>null)
  if(!info || !info.ino || !(info.isDirectory() || info.isFile() && info.nlink===1n && isDocument(path))) return
  return [info.isDirectory()?'d':'f',info.dev,info.ino,info.birthtimeNs].join(':')
}

type Group={
  entries:Map<string,Promise<string|undefined>>
  watcher?:FSWatcher
  timer?:ReturnType<typeof setTimeout>
  names:Set<string>
}

export class RenameTracker {
  private groups=new Map<string,Group>()
  constructor(private renamed:(from:string,to:string)=>void) {}

  track(paths:Set<string>) {
    for(const [parent,group] of this.groups) {
      for(const path of group.entries.keys()) if(!paths.has(path)) group.entries.delete(path)
      if(!group.entries.size) {
        clearTimeout(group.timer)
        group.watcher?.close()
        this.groups.delete(parent)
      }
    }
    for(const path of paths) {
      const parent=dirname(path)
      if(path===parent) continue
      const group=this.groups.get(parent) ?? this.subscribe(parent)
      if(!group.entries.has(path)) group.entries.set(path,identity(path))
    }
  }

  private subscribe(parent:string) {
    const group:Group={entries:new Map(),names:new Set()}
    this.groups.set(parent,group)
    try {
      group.watcher=watch(parent,{persistent:false},(event,name)=>{
        if(event!=='rename' && name && !group.entries.has(join(parent,name))) return
        if(name) group.names.add(name)
        clearTimeout(group.timer)
        group.timer=setTimeout(()=>void this.check(parent,group),70)
      })
      group.watcher.on('error',()=>group.watcher?.close())
    } catch { /* Recheck on window focus when notifications are unavailable. */ }
    return group
  }

  async refresh() {
    await Promise.all([...this.groups].map(([parent,group])=>{
      clearTimeout(group.timer)
      return this.check(parent,group)
    }))
  }

  private async check(parent:string,group:Group) {
    const names=group.names
    group.names=new Set()
    let siblings:Awaited<ReturnType<typeof children>>|undefined
    const children=()=>readdir(parent,{withFileTypes:true}).catch(()=>[])
    for(const [from,before] of [...group.entries]) {
      const original=await before
      const actual=await realpath(from).catch(()=>null)
      if(actual===from) {
        // Atomic saves replace the inode at the same path.
        // A rename between realpath and lstat must not erase our last known identity.
        const current=await identity(from)
        if(current && current!==original && group.entries.get(from)===before) group.entries.set(from,Promise.resolve(current))
        continue
      }
      if(!original || group.entries.get(from)!==before) continue
      // An ancestor may have moved or been replaced with a symlink. Its own
      // parent watcher handles the rename, including all descendants.
      if(await realpath(parent).catch(()=>null)!==parent) return
      if(actual && await identity(from)!==original) continue
      const match=async(name:string)=>{
        const to=join(parent,name)
        if(to===from || dirname(to)!==parent || await identity(to)!==original) return false
        if(await realpath(to).catch(()=>null)!==to) return false
        if(group.entries.get(from)===before) this.renamed(from,to)
        return true
      }
      // Usually both names arrive together. Some volumes only report the old
      // name, so fall back to looking at siblings if the original disappeared.
      let found=false
      for(const name of names) if(await match(name)) {found=true;break}
      if(found || group.entries.get(from)!==before) continue
      siblings??=await children()
      for(const entry of siblings) {
        if(group.entries.get(from)!==before) break
        if(original.startsWith('d:') ? !entry.isDirectory() : !entry.isFile() || !isDocument(entry.name)) continue
        if(await match(entry.name)) {found=true;break}
      }
      // A deletion must not trigger another directory scan on every focus.
      if(!found && group.entries.get(from)===before) group.entries.set(from,Promise.resolve(undefined))
    }
  }
}
