// Both the regular benchmark and the optional paired control use the
// same archives and byte-for-byte identical documents.
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {readFile,realpath,stat} from 'node:fs/promises'
import {join} from 'node:path'

export async function readingBuild(path) {
  const input=await realpath(path)
  const asar=input.endsWith('.app')?await realpath(join(input,'Contents','Resources','app.asar')):input
  assert.ok(asar.endsWith('.asar') && (await stat(asar)).isFile(),'需要 .app 应用或 .asar 文件')
  const sha256=createHash('sha256').update(await readFile(asar)).digest('hex')
  return {asar,sha256}
}

export function documentOf(size) {
  const lines=['# 市集方案\n\n']
  if(size>100000) lines.push('![场地](venue.webp)\n\n')
  let bytes=Buffer.byteLength(lines.join(''))
  for(let i=1;bytes<size;i++) {
    const part=(i%9===1?'## 章节 '+i+'\n\n':'')+'第 '+i+' 段。'+
      '现场分为手作、餐饮和展陈三个区域，预算包含交通、安保和雨天备用场地。'.repeat(4)+'\n\n'
    if(bytes+Buffer.byteLength(part)>size)break
    bytes+=Buffer.byteLength(part)
    lines.push(part)
  }
  return lines.join('')+'。'.repeat(Math.floor((size-bytes)/3))+' '.repeat((size-bytes)%3)
}
