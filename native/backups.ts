import {constants} from 'node:fs'
import {open,unlink} from 'node:fs/promises'
import {extname} from 'node:path'

const maxBytes=16*1024*1024
function check(path:string,size:number) {
  if(extname(path).toLowerCase()!=='.json') throw new Error('请使用 .json 备份文件')
  if(size>maxBytes) throw new Error('备份超过 16 MB，无法处理')
}

export async function saveBackup(path:string,json:string) {
  if(typeof json!=='string' || !json.length) throw new Error('没有可保存的阅读记录')
  check(path,Buffer.byteLength(json))
  // Do not follow links or truncate another app's JSON, even when the
  // platform save dialog has offered to replace an existing destination.
  const file=await open(path,'wx',0o600)
  try {
    await file.writeFile(json)
    await file.sync()
  } catch(error) {
    await unlink(path).catch(()=>{})
    throw error
  } finally {await file.close()}
}

export async function readBackup(path:string) {
  check(path,0)
  const file=await open(path,constants.O_RDONLY|constants.O_NONBLOCK|constants.O_NOFOLLOW)
  try {
    const info=await file.stat()
    if(!info.isFile()) throw new Error('请选择普通文件')
    const {size}=info
    check(path,size)
    const buffer=Buffer.alloc(size+1)
    let offset=0
    while(offset<buffer.length) {
      const {bytesRead}=await file.read(buffer,offset,buffer.length-offset,offset)
      if(!bytesRead) break
      offset+=bytesRead
    }
    if(offset!==size) throw new Error('备份正在变化，请稍后重试')
    try {return new TextDecoder('utf-8',{fatal:true}).decode(buffer.subarray(0,size))}
    catch {throw new Error('无法识别备份的文本编码')}
  } finally {await file.close()}
}
