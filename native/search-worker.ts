import {configureLocale} from '../shared/i18n'
import {parentPort} from 'node:worker_threads'
import {constants,openSync,closeSync,readSync,fstatSync,realpathSync} from 'node:fs'
import {decodeText,documentLimitMiB} from './files'
import {SearchIndex} from './search'

// This file only runs off the Electron main thread. Reuse a buffer for small
// reads and avoid four cross-thread filesystem dispatches for every note.
const scratch=Buffer.allocUnsafe(64*1024)
function readText(path:string) {
  if(realpathSync.native(path)!==path) throw new Error('Path changed')
  const fd=openSync(path,constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const info=fstatSync(fd)
    if(!info.isFile() || info.size>documentLimitMiB*1024*1024) throw new Error('Not a searchable document')
    const bytes=info.size<=scratch.length ? scratch.subarray(0,info.size) : Buffer.allocUnsafe(info.size)
    let at=0
    while(at<bytes.length) {
      const n=readSync(fd,bytes,at,bytes.length-at,at)
      if(!n) throw new Error('File changed during search')
      at+=n
    }
    return decodeText(bytes).text
  } finally {closeSync(fd)}
}
const index=new SearchIndex(readText)
let active=0
parentPort!.on('message',async({id,roots,known,query,body,allWords,options,locale})=>{
  active=id
  if(!id) return
  try {
    configureLocale(locale)
    const hits=await index.run(roots,known,query,body,()=>id!==active,allWords,options)
    if(id===active) parentPort!.postMessage({id,hits})
  } catch {
    index.clear()
    if(id===active) parentPort!.postMessage({id})
  }
})
