import {literalMatches,fold,type MatchOptions} from '../shared/matches'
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
  if(/[\s_\-]/.test(key) || /[\s_\-]/.test(lower)) {
    const joined=compact(lower).indexOf(letters)
    if(joined>=0) return 180+joined
  }
  let cursor=-1,gaps=0
  for(const c of letters) {
    const i=lower.indexOf(c,cursor+1)
    if(i<0) return Infinity
    gaps+=i-cursor-1
    cursor=i
  }
  return 500+gaps
}
const normalize=(value:string)=>fold(value)
const compact=(key:string)=>key.replace(/[\s_\-]+/g,'')||key
export function score(name:string,query:string) {
  const key=normalize(query)
  return rank(normalize(name),key,compact(key))
}

type FileRow={path:string,name:string,watched:boolean,filter?:Uint32Array,initials?:string}
type Read=(path:string)=>string|Promise<string>
type Stop=()=>boolean
type Ranked=Hit&{rank:number}
const limit=100
const maxBytes=32*1024*1024
const maxWatches=256
const maxAge=90_000

async function matchNames(rows:FileRow[],key:string,stop:Stop) {
  const results:Ranked[]=[]
  const query=normalize(key)
  const letters=compact(query)
  const words=query.split(/\s+/)
  const useInitials=words.some(s=>/^[a-z][a-z0-9]*$/.test(s))
  const han=/\p{Script=Han}/u
  let convert:typeof import('pinyin-pro').pinyin|undefined
  // Numbered notes often share a Chinese title. Keep polyphonic phrases
  // intact and only split off a trailing number or separator. This small
  // per-query cache is released as soon as the result list is ready.
  const titles=new Map<string,string>()
  function initials(name:string) {
    const stem=name.replace(/\.[^.]+$/,'')
    const parts=stem.match(/^(\p{Script=Han}+)([0-9\s._-]+)$/u)
    const title=parts?.[1]??stem
    let value=parts?titles.get(title):undefined
    if(value===undefined) {
      value=convert!(title,{pattern:'first',toneType:'none',separator:''}).toLowerCase().replace(/[\s._-]/g,'')
      if(parts && titles.size<2048) titles.set(title,value)
    }
    return parts ? value+parts[2].replace(/[\s._-]/g,'') : value
  }
  let slice=performance.now()
  for(const row of rows) {
    if(stop()) return []
    if(performance.now()-slice>=16) {
      await yieldThread()
      if(stop()) return []
      slice=performance.now()
    }
    let value=rank(row.name,query,letters)
    if(!Number.isFinite(value) && (words.length>1 || useInitials && han.test(row.name))) {
      let sum=0
      for(const word of words) {
        let cost=rank(row.name,word,word)
        if(!Number.isFinite(cost) && /^[a-z][a-z0-9]*$/.test(word) && han.test(row.name)) {
          if(row.initials===undefined) {
            convert??=(await import('pinyin-pro')).pinyin
            row.initials=initials(row.name)
          }
          const at=row.initials.indexOf(word)
          if(at>=0) cost=1000+at
        }
        sum+=cost
        if(!Number.isFinite(sum)) break
      }
      value=sum
    }
    if(Number.isFinite(value)) results.push({path:row.path,rank:value})
    if(!query && results.length===limit) break
  }
  return results.sort((a,b)=>a.rank-b.rank).slice(0,limit)
}

function appendHits(hits:Hit[],path:string,text:string,normalized:string,key:string,multi:boolean,options:MatchOptions) {
  let nth=0,last=-1,count=0
  for(const {from,to} of literalMatches(text,key,options,normalized)) {
    if(from>last) {
      const start=text.lastIndexOf('\n',from)+1
      last=text.indexOf('\n',from)
      if(last<0) last=text.length
      const snippet=text.slice(Math.max(start,from-38),Math.min(last,to+78)).trim()
      hits.push(multi?{path,snippet,nth,term:key}:{path,snippet,nth})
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

  async run(roots:string[],known:string[],query:string,body:boolean,stop:Stop,allWords=false,options:MatchOptions={}) {
    const key=fold(query.trim().slice(0,200),options.matchCase)
    if(stop()) return []
    const catalog=await this.list(roots,stop)
    if(stop()) return []
    if(!catalog) return search(roots,known,query,body,stop,allWords,options)
    // Opening a hit reorders recent documents. Keep filters for all other files.
    const first=new Set(known.filter(isMarkdown))
    const head=[...first].map(path=>this.byPath.get(path)??{path,name:normalize(basename(path)),watched:false})
    const rows:FileRow[]=first.size ? [...head,...catalog.filter(row=>!first.has(row.path))] : catalog
    if(!body || !key) return matchNames(rows,key,stop)
    const terms=allWords?[...new Set(key.split(/\s+/))]:[key]
    const version=this.revision,hits:Hit[]=[],checks=terms.flatMap(term=>probes(fold(term)))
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
      const normalized=fold(text,options.matchCase)
      if(row.watched && !row.filter && this.bytes<maxBytes && version===this.revision) {
        const filter=signature(options.matchCase?fold(normalized):normalized)
        if(filter && this.bytes+filter.byteLength<=maxBytes) {
          row.filter=filter
          this.bytes+=filter.byteLength
        }
      }
      if(terms.length===1 || terms.every(term=>!literalMatches(text,term,options,normalized).next().done))
        appendHits(hits,row.path,text,normalized,terms[0],key!==terms[0],options)
      if(hits.length>=limit) break
    }
    if(stop()) return []
    // Don't mix results from two generations during an external write.
    if(version!==this.revision) return search(roots,known,query,body,stop,allWords,options)
    return hits
  }
}

// Stateless asynchronous fallback when a worker cannot start.
export async function search(roots:string[],known:string[],query:string,body:boolean,cancelled:Stop,allWords=false,options:MatchOptions={}):Promise<Hit[]> {
  const index=new SearchIndex(async path=>(await readDocument(path)).text,0)
  return index.run(roots,known,query,body,cancelled,allWords,options)
}
