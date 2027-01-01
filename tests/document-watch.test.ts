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

test('directory hints and polling coalesce the same atomic save for independent panes',{timeout:20000},async t=>{
  const {path,replace,clear}=await fixture()
  const {version}=await readSnapshot(path)
  let left=0,right=0
  const a=watchDocument(path,()=>left++,version)
  const b=watchDocument(path,()=>right++,version)
  t.after(async()=>{a();b();await clear()})
  await Promise.all([a.check(),b.check()])
  assert.deepEqual([left,right],[0,0])
  await replace('第二版')
  await Promise.all([a.check(),a.check(),b.check()])
  // Let the polling watcher see the same version after the directory hint.
  await new Promise(resolve=>setTimeout(resolve,800))
  assert.deepEqual([left,right],[1,1])
  a()
  await replace('第三版')
  await Promise.all([a.check(),b.check()])
  assert.deepEqual([left,right],[1,2])
  await rm(path)
  await Promise.all([b.check(),b.check()])
  assert.equal(right,3)
  await replace('恢复了')
  await b.check()
  assert.equal(right,4)
})

test('a save is still detected when no directory hint arrives',{timeout:25000},async t=>{
  const {path,replace,clear}=await fixture()
  const {version}=await readSnapshot(path)
  const noticed=Promise.withResolvers<void>()
  const stop=watchDocument(path,()=>noticed.resolve(),version)
  const timeout=setTimeout(()=>noticed.reject(new Error('Polling did not report the change')),20000)
  t.after(async()=>{clearTimeout(timeout);stop();await clear()})
  await stop.check()
  await replace('静默替换')
  await noticed.promise
  assert.equal((await readSnapshot(path)).file.text,'静默替换')
})
