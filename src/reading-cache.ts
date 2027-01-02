import {readingParts} from './markdown'

export const longText=(text:string)=>text.length>=16*1024 && text.length<=1024*1024
export type ImageSizes=Map<string,{width:number,height:number}>
export type ReadingPlan={parts:ReturnType<typeof readingParts>,sizes?:ImageSizes}
type Entry={text:string,plan:ReadingPlan,units:number}

// Bound the source and parser output together in UTF-16 units. Charge for
// each separate piece as well, including the short runs between paragraphs.
const budget=4*1024*1024
function cost(text:string,parts:ReadingPlan['parts']) {
  if(typeof parts==='string') return text.length+parts.length
  if(parts.length>16384) return Infinity
  let total=text.length+parts.length*64
  for(const piece of parts) total+=typeof piece==='string'?piece.length:piece.text.length
  return total
}

// Owned by one reader window. Keep parser output only, never trusted markup,
// live nodes, image bytes, or resource URLs created by the renderer.
export function readingCache(parse=readingParts) {
  const entries=new Map<string,Entry>()
  function forget(matches:(path:string)=>boolean) {
    for(const path of entries.keys()) if(matches(path)) entries.delete(path)
  }
  function read(path:string,text:string,force=false):ReadingPlan {
    const old=entries.get(path)
    entries.delete(path)
    if(!force && old?.text===text) {
      entries.set(path,old)
      return old.plan
    }
    const parts=parse(text)
    if(!path || !longText(text)) return {parts}
    const units=cost(text,parts)
    if(units>budget) return {parts}
    let total=units
    for(const entry of entries.values()) total+=entry.units
    for(const [key,entry] of entries) {
      if(entries.size<4 && total<=budget) break
      total-=entry.units
      entries.delete(key)
    }
    const plan={parts,sizes:new Map()}
    entries.set(path,{text,plan,units})
    return plan
  }
  return {read,forget}
}
