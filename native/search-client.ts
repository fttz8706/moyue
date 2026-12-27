import {locale} from '../shared/i18n'
import type {MatchOptions} from '../shared/matches'
import {join} from 'node:path'
import {Worker} from 'node:worker_threads'
import {search} from './search'
import type {Hit} from './shared'

type Pending={id:number,complete:(value:Hit[]|undefined)=>void}

export class SearchClient {
  private worker?:Worker
  private pending?:Pending
  private serial=0
  private idle?:NodeJS.Timeout

  private start() {
    const worker=new Worker(join(__dirname,'search-worker.cjs'))
    worker.on('message',({id,hits})=>{
      if(worker!==this.worker || id!==this.pending?.id) return
      this.pending?.complete(hits)
      this.pending=undefined
    })
    const stopped=()=>{
      if(worker!==this.worker) return
      this.worker=undefined
      this.pending?.complete(undefined)
      this.pending=undefined
    }
    worker.on('error',stopped)
    worker.on('exit',stopped)
    return worker
  }
  cancel() {
    this.serial++
    if(this.pending) {
      this.pending.complete([])
      this.pending=undefined
      this.worker?.postMessage({id:0})
    }
    clearTimeout(this.idle)
    if(this.worker) this.idle=setTimeout(()=>this.dispose(),90_000).unref()
  }
  dispose() {
    this.cancel()
    clearTimeout(this.idle)
    void this.worker?.terminate()
    this.worker=undefined
  }
  async run(roots:string[],known:string[],query:string,body:boolean,allWords=false,options:MatchOptions={}) {
    this.cancel()
    clearTimeout(this.idle)
    const id=this.serial
    let result:Hit[]|undefined
    try {
      const worker=this.worker??=this.start()
      result=await new Promise<Hit[]|undefined>(complete=>{
        this.pending={id,complete}
        worker.postMessage({id,roots,known,query,body,allWords,options,locale})
      })
    } catch { /* A build without worker support still has the async reader. */ }
    if(this.serial!==id) return []
    this.idle=setTimeout(()=>this.dispose(),90_000).unref()
    return result??search(roots,known,query,body,()=>this.serial!==id,allWords,options)
  }
}
