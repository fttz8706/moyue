import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rename,rm,utimes,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {readSnapshot,watchDocument} from '../native/files'

async function fixture() {
  const dir=await mkdtemp(join(tmpdir(),'moyue-watch-'))
  const path=join(dir,'文章.md')
  const stamp=new Date('2025-01-01')
  async function replace(text:string) {
    await writeFile(path+'.tmp',text)
    await utimes(path+'.tmp',stamp,stamp)
    await rename(path+'.tmp',path)
  }
  await replace('第一版')
  return {path,replace,clear:()=>rm(dir,{recursive:true,force:true})}
}

test('a same-size atomic save between reading and watching is noticed even with identical mtime',{timeout:15000},async t=>{
  const {path,replace,clear}=await fixture()
  t.after(clear)
  const {file,version}=await readSnapshot(path)
  await replace('第二版')
  const changed=Promise.withResolvers<void>()
  const stop=watchDocument(path,()=>changed.resolve(),version)
  t.after(stop)
  await changed.promise
  const next=await readSnapshot(path)
  assert.equal(file.text,'第一版')
  assert.equal(next.file.text,'第二版')
  assert.equal(next.file.modified,file.modified)
  assert.equal(next.version.size,version.size)
  assert.notEqual(next.version.ino,version.ino)
})

test('an obsolete check cannot change a reopened tab or unsubscribe the new watcher',{timeout:15000},async t=>{
  const {path,clear}=await fixture()
  t.after(clear)
  const {version}=await readSnapshot(path)
  await rm(path)
  const events:string[]=[]
  const stop=watchDocument(path,()=>events.push('old'),version)
  const gone=Promise.withResolvers<void>()
  const close=watchDocument(path,()=>{events.push('current');gone.resolve()},version)
  t.after(close)
  stop()
  await gone.promise
  assert.deepEqual(new Set(events),new Set(['current']))
})
