import {blockLimit} from './block-diff'
import type {Baseline} from './change-history'

const totalLimit=48000,version=1
type Saved={path:string,keys:number[],coarse?:boolean,confirmed:boolean,own:boolean}

// Deliberately enumerate fields. In particular, never serialize a Snapshot:
// in the current session it may still contain short excerpts of deleted text.
export function encodeBaselines(records:Map<string,Baseline>,recent:string[]) {
  const files:Saved[]=[]
  let left=totalLimit
  for(const path of recent.slice(0,20)) {
    const item=records.get(path)
    if(!item || item.snapshot.keys.length>left) continue
    const {keys,coarse}=item.snapshot
    files.push({path,keys,coarse,confirmed:item.confirmed,own:item.own})
    left-=keys.length
  }
  return files.length?JSON.stringify({version,files}):null
}

export function decodeBaselines(value:string|null,recent:string[]) {
  const records=new Map<string,Baseline>()
  if(!value || value.length>1200000) return records
  const allowed=new Set(recent.slice(0,20))
  let data
  try {data=JSON.parse(value)} catch {return records}
  if(data?.version!==version || !Array.isArray(data.files)) return records
  let left=totalLimit
  for(const file of data.files.slice(0,20)) {
    if(!allowed.has(file?.path) || !Array.isArray(file.keys)) continue
    const {path,keys,coarse,confirmed,own}=file as Saved
    if(keys.length>Math.min(blockLimit,left) || (coarse && keys.length!==1) ||
      (coarse!==undefined && typeof coarse!=='boolean') || typeof confirmed!=='boolean' ||
      typeof own!=='boolean' || keys.some(k=>!Number.isSafeInteger(k) || !k || Math.abs(k)>2**52)) continue
    records.set(path,{snapshot:{keys,coarse},confirmed,own,count:0})
    left-=keys.length
  }
  return new Map([...records].reverse())
}
