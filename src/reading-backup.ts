import {extensions,readingHistoryLimit} from '../native/shared'
import type {Mark} from './marks'
import {colors} from './note-library'
import type {Place} from './places'

export type Records={
  annotations:Mark[]
  places:Record<string,Place>
  referencePlaces:Record<string,Place>
}
export type Backup=Records & {format:'app.moyue.reader.backup',version:1,created:number}
const annotationLimit=10000
const validNumber=(v:unknown,min:number,max:number)=>typeof v==='number' && v>=min && v<=max
const integer=(v:unknown,max=0xffffffff)=>Number.isSafeInteger(v) && validNumber(v,0,max)
const string=(v:unknown,limit:number):v is string=>typeof v==='string' && v.length<=limit
const record=(v:unknown):v is Record<string,unknown>=>!!v && typeof v==='object' && !Array.isArray(v)
function fields(v:unknown,names:string):v is Record<string,unknown> {
  if(!record(v)) return false
  const keys=names.split(' ')
  return Object.keys(v).every(key=>keys.includes(key))
}
function documentPath(v:unknown) {
  if(!string(v,4096) || !v.startsWith('/') || v.includes('\0')) return false
  const parts=v.slice(1).split('/')
  if(parts.some(p=>!p || p==='.' || p==='..')) return false
  const file=parts.at(-1)!,dot=file.lastIndexOf('.')
  return dot>0 && extensions.includes(file.slice(dot+1).toLowerCase())
}
const time=(v:unknown)=>integer(v,8640000000000000)
function mark(m:unknown):m is Mark {
  return fields(m,'id path quote start context following version repeated section note color bookmark updated feedback') &&
    string(m.id,180) && !!m.id.trim() && (m.path==='' || documentPath(m.path)) &&
    string(m.quote,15000) && !!m.quote.trim() && integer(m.start) && string(m.context,128) &&
    (m.following===undefined || string(m.following,128)) && (m.version===undefined || integer(m.version)) &&
    (m.repeated===undefined || typeof m.repeated==='boolean') &&
    (m.section===undefined || string(m.section,180)) && string(m.note,10000) &&
    typeof m.color==='string' && colors.includes(m.color) && typeof m.bookmark==='boolean' &&
    (m.updated===undefined || time(m.updated)) &&
    (m.feedback===undefined || m.feedback===false || m.feedback===true && !m.bookmark && !!m.path && !!m.note.trim())
}
function paragraph(v:unknown) {
  return fields(v,'block offset length hash before after') && integer(v.block) &&
    integer(v.length) && integer(v.offset) && Number(v.offset)<Number(v.length) &&
    integer(v.hash) && integer(v.before) && integer(v.after)
}
function place(v:unknown) {
  return fields(v,'ratio anchor nearby inset updated') && validNumber(v.ratio,0,1) &&
    (v.updated===undefined || time(v.updated)) && (v.inset===undefined || validNumber(v.inset,-100000,100000)) &&
    (v.anchor===undefined || paragraph(v.anchor)) &&
    (v.nearby===undefined || Array.isArray(v.nearby) && v.nearby.length<=3 && v.nearby.every(paragraph))
}
function places(v:unknown) {
  return record(v) && Object.keys(v).length<=readingHistoryLimit &&
    Object.entries(v).every(([path,value])=>documentPath(path) && place(value))
}

// Validate the whole archive before preview. A malformed record must never
// silently turn a partial restore into an apparent success.
export function parseBackup(json:string):Backup {
  let v:unknown
  try {v=JSON.parse(json)} catch {throw new Error('备份文件损坏，无法解析 JSON')}
  if(!fields(v,'format version created annotations places referencePlaces') || v.format!=='app.moyue.reader.backup')
    throw new Error('请选择墨阅导出的阅读备份')
  if(v.version!==1) throw new Error('不支持此备份版本，请检查墨阅版本')
  if(Array.isArray(v.annotations) && v.annotations.length>annotationLimit)
    throw new Error('一次最多备份 1 万条批注、高亮和书签')
  if(!time(v.created) || !Array.isArray(v.annotations) ||
     !v.annotations.every(mark) || new Set(v.annotations.map(m=>m.id)).size!==v.annotations.length ||
     !places(v.places) || !places(v.referencePlaces)) throw new Error('备份中的记录无效或不完整')
  return v as Backup
}
export function serializeBackup(data:Records) {
  const {annotations,places,referencePlaces}=data
  const json=JSON.stringify({format:'app.moyue.reader.backup',version:1,created:Date.now(),annotations,places,referencePlaces})
  parseBackup(json)
  return json
}

function same(a:Mark|Place,b:Mark|Place) {
  // Reading the same position may update only its timestamp.
  const canonical=(v:Mark|Place)=>JSON.stringify(v,(key,value)=>{
    if(key==='updated') return undefined
    return record(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value
  })
  return canonical(a)===canonical(b)
}
export function planRestore(local:Records,backup:Backup,preferBackup:boolean,remember:boolean) {
  let added=0,conflicts=0,identical=0,skipped=0
  function accept(existing:Mark|Place|undefined,incoming:Mark|Place) {
    if(!existing) {added++;return true}
    if(same(existing,incoming)) {identical++;return false}
    conflicts++
    return preferBackup
  }
  const marks=new Map(local.annotations.map(m=>[m.id,m]))
  for(const item of backup.annotations) if(accept(marks.get(item.id),item)) marks.set(item.id,item)
  const annotations=Array.from(marks.values()).sort((a,b)=>(b.updated??0)-(a.updated??0))
  function merge(key:'places'|'referencePlaces') {
    const result={...local[key]}
    const entries=Object.entries(backup[key]).sort(([,a],[,b])=>(b.updated??0)-(a.updated??0))
    for(const [path,value] of entries) {
      if(!remember || !result[path] && Object.keys(result).length>=readingHistoryLimit) {skipped++;continue}
      if(accept(result[path],value)) result[path]=value
    }
    return Object.fromEntries(Object.entries(result).sort(([,a],[,b])=>(a.updated??0)-(b.updated??0)))
  }
  const records={annotations,places:merge('places'),referencePlaces:merge('referencePlaces')}
  // Keep a restored collection exportable, even when both archives fit separately.
  const overLimit=annotations.length>annotationLimit
  return {records,added,conflicts,identical,skipped,overLimit,changed:overLimit?0:added+(preferBackup?conflicts:0)}
}

type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
export function applyRestore(storage:Store,records:Records,remember:boolean) {
  const changes=new Map<string,string|null>()
  changes.set('moyue.annotations',JSON.stringify(records.annotations))
  if(remember) {
    changes.set('positions',null)
    for(const key of ['places','referencePlaces'] as const)
      changes.set('moyue.'+key,Object.keys(records[key]).length?JSON.stringify(records[key]):null)
  }
  const writes=Array.from(changes,([key,next])=>{
    const old=storage.getItem(key)
    return {key,next,old,growth:(next?.length??0)-(old?.length??0)}
  }).filter(w=>w.old!==w.next).sort((a,b)=>a.growth-b.growth)
  const put=(key:string,value:string|null)=>value===null?storage.removeItem(key):storage.setItem(key,value)
  // Free space first and roll back successful writes in the opposite order
  // on quota failure. Do not publish changes to the live reader until done.
  let committed=0
  try {
    for(const w of writes) {put(w.key,w.next);committed++}
  } catch(error) {
    for(const w of writes.slice(0,committed).reverse()) put(w.key,w.old)
    throw error
  }
}
