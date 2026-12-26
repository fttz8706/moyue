import {basename,join} from 'node:path'
import {watch,type FSWatcher} from 'node:fs'
import {realpath} from 'node:fs/promises'
import {setImmediate as yieldThread} from 'node:timers/promises'
import {readDocument} from './files'
import {folderEntries,isMarkdown} from './folders'
import {possible,probes,signature} from './search-filter'
import type {Hit} from './shared'

function rank(lower:string,key:string,letters:string) {
  const at=lower.indexOf(key)
  if(at>=0) return at ? 100+at : 0
  let cursor=-1,gaps=0
  for(const c of letters) {
    const i=lower.indexOf(c,cursor+1)
    if(i<0) return Infinity
    gaps+=i-cursor-1
    cursor=i
  }
  return 500+gaps
}
const normalize=(value:string)=>value.normalize('NFC').toLowerCase()
export function score(name:string,query:string) {
  const key=normalize(query)
  return rank(normalize(name),key,key.replaceAll(' ',''))
}

type FileRow={path:string,name:string,watched:boolean,filter?:Uint32Array}
type Read=(path:string)=>string|Promise<string>
type Stop=()=>boolean
type Ranked=Hit&{rank:number}
const limit=100
const maxBytes=32*1024*1024
const maxWatches=256
const maxAge=90_000

function appendHits(hits:Hit[],path:string,text:string,lower:string,key:string) {
  let nth=0,last=-1,count=0
  for(let i=lower.indexOf(key);i!==-1;i=lower.indexOf(key,i+key.length)) {
    if(i>last) {
      const start=text.lastIndexOf('\n',i)+1
      last=text.indexOf('\n',i)
      if(last<0) last=text.length
      const snippet=text.slice(Math.max(start,i-38),Math.min(last,i+key.length+78)).trim()
      hits.push({path,snippet,nth})
      if(++count===5 || hits.length>=limit || last===text.length) break
    }
    nth++
  }
}

// One short-lived index per window. Only file names and negative-test bitmaps
// survive a query. No full text, snippets or on-disk index are retained.
export class SearchIndex {
  private rows:FileRow[]=[]
  private byPath=new Map<string,FileRow>()
  private watches=new Map<string,FSWatcher>()
  private scope=''
  private expires=0
  private bytes=0
  private revision=0
  constructor(private read:Read, private watchLimit=maxWatches) {}

  clear() {
    for(const watcher of this.watches.values()) watcher.close()
    this.watches.clear()
    this.byPath.clear()
    this.rows=[]
    this.scope=''
    this.bytes=0
    this.revision++
  }
  private subscribe(path:string) {
    if(this.watches.size>=this.watchLimit) return false
    try {
      const w=watch(path,{persistent:false},(event,name)=>{
        if(this.watches.get(path)!==w) return
        const file=name && this.byPath.get(join(path,name))
        if(event!=='change'|| !file) {
          // Directory moves, removals, atomic saves and ambiguous events can
          // change the allowed paths. Drop the snapshot including descendant watches.
          this.clear()
        } else {
          if(file.filter) this.bytes-=file.filter.byteLength
          file.filter=undefined
          this.revision++
        }
      })
      this.watches.set(path,w)
      w.on('error',()=>{if(this.watches.get(path)===w)this.clear()})
      return true
    } catch {return false}
  }

  private async list(roots:string[],stop:Stop) {
    const scope=JSON.stringify(roots)
    if(this.scope===scope && Date.now()<this.expires) return this.rows
    this.clear()
    const version=this.revision
    const rows:FileRow[]=[],seen=new Map<string,FileRow>()
    const add=(path:string,watched:boolean)=>{
      const old=seen.get(path)
      if(old) {old.watched ||= watched;return}
      const row={path,name:normalize(basename(path)),watched}
      rows.push(row)
      seen.set(path,row)
    }
    const queue=new Set(roots)
    let stable=true
    for(const path of queue) {
      if(stop()||version!==this.revision) return
      if(await realpath(path).catch(()=>null)!==path) {stable=false;continue}
      if(stop()||version!==this.revision) return
      const watched=this.subscribe(path)
      if(!watched) stable=false
      const entries=await folderEntries(path).catch(()=>null)
      if(!entries) {stable=false;continue}
      for(const file of entries) {
        if(file.directory) queue.add(file.path)
        else add(file.path,watched)
      }
    }
    if(stop()||version!==this.revision) return
    if(stable && rows.length<=65536) {
      this.rows=rows
      this.byPath=seen
      this.scope=scope
      this.expires=Date.now()+maxAge
    } else {
      // Network shares and very large trees may not support reliable watches.
      // Search them directly rather than trusting stale filters.
      this.clear()
      for(const row of rows) row.watched=false
    }
    return rows
  }

  async run(roots:string[],known:string[],query:string,body:boolean,stop:Stop) {
    const key=query.trim().slice(0,200).toLowerCase()
    if(stop()) return []
    const catalog=await this.list(roots,stop)
    if(stop()) return []
    if(!catalog) return search(roots,known,query,body,stop)
    // Opening a hit reorders recent documents. Keep filters for all other files.
    const first=new Set(known.filter(isMarkdown))
    const head=[...first].map(path=>this.byPath.get(path)??{path,name:normalize(basename(path)),watched:false})
    const rows:FileRow[]=first.size ? [...head,...catalog.filter(row=>!first.has(row.path))] : catalog
    if(!body || !key) {
      const results:Ranked[]=[]
      const name=normalize(key),letters=name.replaceAll(' ','')
      for(const row of rows) {
        const score=rank(row.name,name,letters)
        if(Number.isFinite(score)) results.push({path:row.path,rank:score})
        if(!name && results.length===limit) break
      }
      return results.sort((a,b)=>a.rank-b.rank).slice(0,limit)
    }
    const version=this.revision,hits:Hit[]=[],checks=probes(key)
    let slice=performance.now()
    for(const row of rows) {
      if(stop()) return []
      if(row.filter && !possible(row.filter,checks)) continue
      if(performance.now()-slice>=12) {
        await yieldThread()
        if(stop()) return []
        if(version!==this.revision) break
        slice=performance.now()
      }
      let text:string
      try {
        const result=this.read(row.path)
        text=typeof result==='string'?result:await result
      } catch {continue}
      const lower=text.toLowerCase()
      if(row.watched && !row.filter && this.bytes<maxBytes && version===this.revision) {
        const filter=signature(lower)
        if(filter && this.bytes+filter.byteLength<=maxBytes) {
          row.filter=filter
          this.bytes+=filter.byteLength
        }
      }
      appendHits(hits,row.path,text,lower,key)
      if(hits.length>=limit) break
    }
    if(stop()) return []
    // Don't mix results from two generations during an external write.
    if(version!==this.revision) return search(roots,known,query,body,stop)
    return hits
  }
}

// Stateless asynchronous fallback when a worker cannot start.
export async function search(roots:string[],known:string[],query:string,body:boolean,cancelled:Stop):Promise<Hit[]> {
  const index=new SearchIndex(async path=>(await readDocument(path)).text,0)
  return index.run(roots,known,query,body,cancelled)
}
