import {encodeBaselines,decodeBaselines} from './comparison-storage'
import {differences,reviewPoint,type Change,type ReviewPoint} from './block-diff'
import type {Snapshot} from './document-blocks'
import {relocated} from '../native/paths'

export type Baseline={
  snapshot:Snapshot,confirmed:boolean,own:boolean,count:number,round?:symbol
  point?:ReviewPoint,restored?:'pending'|'clean',stale?:boolean
}
export type OwnEdit='clean'|'mixed'

export function changeHistory() {
  let records=new Map<string,Baseline>()
  function remember(path:string,baseline:Baseline) {
    records.delete(path)
    records.set(path,baseline)
    if(records.size>20) records.delete(records.keys().next().value!)
    // Keep only bounded, short excerpts for the last few files. Older files
    // can still be compared using keys, with no retained copy of the page.
    let skip=records.size-4
    for(const item of records.values()) {
      if(skip--<=0) break
      if(item.snapshot.excerpts) item.snapshot={keys:item.snapshot.keys}
    }
  }
  function start(snapshot:Snapshot,confirmed:boolean):Baseline {
    return {snapshot,confirmed,own:false,count:0}
  }
  function compare(path:string,current:Snapshot,edit?:OwnEdit) {
    const base=records.get(path)
    if(!base || (edit==='clean' && !base.count && base.restored!=='pending')) {
      const baseline=start(current,base?.confirmed??false)
      remember(path,baseline)
      return {baseline,changes:[]}
    }
    const changes=differences(base.snapshot,current)
    // Regain local excerpts when a document is exactly the same as the saved
    // comparison point. A reread of a changed file never advances that point.
    const count=changes?.length??-1
    const baseline:Baseline={snapshot:count?base.snapshot:current,count,own:!!count && (!!edit || base.own),
      confirmed:base.confirmed,round:base.round,point:count>0?base.point:undefined}
    remember(path,baseline)
    return {baseline,changes}
  }
  function visit(baseline:Baseline,change:Change,current:Snapshot) {
    baseline.point=reviewPoint(change,current)
  }
  function notice(path:string) {
    const item=records.get(path)
    if(!item) return ''
    if(item.restored==='pending' || item.count && item.stale) return '上次未核对完'
    return item.count>0?item.count+' 处更新':item.count<0?'文档大幅更新':''
  }
  function confirm(path:string,current:Snapshot) {
    const previous=records.get(path)
    const round=Symbol()
    remember(path,{...start(current,true),round})
    return ()=>{
      if(previous && records.get(path)?.round===round) remember(path,previous)
    }
  }
  function remove(path?:string,next?:string) {
    if(!path) {records.clear();return}
    const move=relocated(path,next||'')
    for(const [p,item] of [...records]) if(move(p)!==p) {
      records.delete(p)
      if(next) records.set(move(p),item)
    }
  }
  return {compare,confirm,remove,visit,notice,
    stale(path:string,value=true) {
      const item=records.get(path)
      if(item) item.stale=value
    },
    forgetRestored(){
      for(const [path,item] of records) if(item.restored) records.delete(path)
    },
    load(value:string|null,recent:string[]){records=decodeBaselines(value,recent)},
    saved:(recent:string[])=>encodeBaselines(records,recent),
    count:(path:string)=>records.get(path)?.count??0}
}
