import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {mkdtemp,readFile,rm,stat,symlink,truncate,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {readBackup,saveBackup} from '../native/backups'
import {applyRestore,parseBackup,planRestore,serializeBackup,type Records} from '../src/reading-backup'

const note={
  id:'a',quote:'河畔 🌿',note:'私人想法',path:'/工作/报告.md',start:3,context:'项目正文',
  color:'sky',bookmark:false,following:'开放。',feedback:true,updated:91,version:100,repeated:false,section:'方案'
}
const mark={...note,id:'b',bookmark:true,feedback:undefined,note:''}
const anchor={block:33,offset:14,length:32,hash:0xffffffff,before:0,after:229}
const place={ratio:.5,inset:37.5,anchor,nearby:[anchor],updated:90}
const original:Records={
  annotations:[note,mark],places:{[note.path]:place},referencePlaces:{'/图书/目录.md':{ratio:0}}
}
const empty:Records={annotations:[],places:{},referencePlaces:{}}
const backup=parseBackup(serializeBackup(original))
const invalid=(overrides:object)=>assert.throws(()=>parseBackup(JSON.stringify({...backup,...overrides})))
test('only the allowlisted records round-trip, including undated notes and precise anchors',()=>{
  const data=JSON.parse(serializeBackup({...original,...{settings:'secret',source:'hidden'}}))
  assert.deepEqual(data.annotations,JSON.parse(JSON.stringify(original.annotations)))
  assert.deepEqual(data.places,original.places)
  assert.deepEqual(data.referencePlaces,original.referencePlaces)
  assert.equal('settings' in data || 'source' in data,false)
  const plan=planRestore(empty,data,false,true)
  assert.equal(plan.added,4)
  assert.equal(plan.changed,4)
  const again=planRestore(plan.records,backup,true,true)
  assert.equal(again.changed,0)
  assert.equal(again.identical,4)
})
test('rejects incomplete, wrong-version, duplicate and malformed records as a whole',()=>{
  for(const value of ['{','[]','null','{"__proto__":{"corrupt":1}}']) assert.throws(()=>parseBackup(value))
  invalid({format:'other'})
  invalid({version:2})
  invalid({created:'today'})
  invalid({unexpected:1})
  invalid({annotations:[note,note]})
  invalid({places:null})
  for(const bad of [{path:'../x.md'},{path:'/../x.md'},{path:'/tmp/data.txt\0'},{path:'/a.json'},
    {id:''},{note:1},{note:'x'.repeat(10001)},{context:1},{quote:' '},{start:-1},{color:'current'},
    {bookmark:1},{bookmark:true,feedback:true},{feedback:'yes'},{version:1.2},{raw:'file'}])
    invalid({annotations:[mark,{...note,...bad}]})
  for(const p of [{ratio:-.1},{ratio:'0'},{ratio:1.1},{anchor:{...anchor,offset:32}},
    {anchor:{...anchor,before:-1}},{nearby:[null]},{inset:true},{text:'secret'}])
    invalid({places:{[note.path]:{...place,...p}}})
  invalid({referencePlaces:{['__proto__']:place}})
})
test('local wins by default and an explicit conflict choice applies only matching identities',()=>{
  const local={annotations:[{...note,note:'电脑上的版本'},{...note,id:'unrelated'}],
    places:{[note.path]:{ratio:.2}},referencePlaces:{'/图书/目录.md':{ratio:0,updated:123}}}
  const keep=planRestore(local,backup,false,true)
  assert.equal(keep.conflicts,2)
  assert.equal(keep.added,1)
  assert.equal(keep.identical,1)
  assert.equal(keep.records.annotations.length,3)
  assert.equal(keep.records.annotations[0].note,'电脑上的版本')
  assert.equal(keep.records.places[note.path].ratio,.2)
  const take=planRestore(local,backup,true,true)
  assert.equal(take.changed,3)
  assert.equal(take.records.annotations.length,3)
  assert.equal(take.records.annotations[0].note,note.note)
  assert.equal(take.records.places[note.path].ratio,.5)
  assert.deepEqual(take.records.referencePlaces,local.referencePlaces)
  assert.equal(local.annotations.length,2)
  assert.equal(local.places[note.path].ratio,.2)
})
test('honors disabled progress and never evicts unrelated positions to fit an import',()=>{
  const disabled=planRestore(empty,backup,true,false)
  assert.equal(disabled.skipped,2)
  assert.equal(disabled.added,2)
  assert.deepEqual(disabled.records.places,{})
  const places=Object.fromEntries(Array.from({length:20},(_,i)=>['/'+i+'.md',place]))
  const full=planRestore({...empty,places},backup,true,true)
  assert.deepEqual(full.records.places,places)
  assert.equal(full.skipped,1)
  assert.equal(full.added,3)
  invalid({places:{...places,...original.places}})
})
test('the preview prevents an unexportable merge without dropping local records',()=>{
  const annotations=Array.from({length:10000},(_,i)=>({...mark,id:String(i)}))
  const local={...empty,annotations}
  const full=parseBackup(serializeBackup(local))
  assert.equal(planRestore(empty,full,false,true).overLimit,false)
  const plan=planRestore(local,backup,true,true)
  assert.equal(plan.overLimit,true)
  assert.equal(plan.changed,0)
  assert.equal(local.annotations.length,10000)
  assert.throws(()=>serializeBackup(plan.records),/1 万/)
})
test('quota failure rolls back legacy and both current stores without touching the rest of the profile',()=>{
  const old=new Map([['settings','{}'],['positions','{"/已读.md":0.8}'],['moyue.annotations','[]'],['moyue.referencePlaces','{}']])
  const map=new Map(old)
  let fail=true
  const storage={getItem:(k:string)=>map.get(k)??null,removeItem:(k:string)=>{map.delete(k)},setItem:(k:string,v:string)=>{
    if(k==='moyue.annotations' && fail) throw new Error('quota')
    map.set(k,v)
  }}
  assert.throws(()=>applyRestore(storage,original,true),/quota/)
  assert.deepEqual(map,old)
  fail=false
  applyRestore(storage,original,false)
  assert.equal(map.get('positions'),old.get('positions'))
  assert.equal(map.has('moyue.places'),false)
  applyRestore(storage,original,true)
  assert.equal(map.has('positions'),false)
  assert.equal(map.get('moyue.places'),JSON.stringify(original.places))
  assert.equal(map.get('moyue.referencePlaces'),JSON.stringify(original.referencePlaces))
  assert.equal(map.get('settings'),'{}')
})
test('native backups are private new files with bounded UTF-8 reads and no overwrite or symlink traversal',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'moyue-backup-'))
  try {
    const file=join(dir,'测试.json'),link=join(dir,'link.json'),wrong=join(dir,'report.md')
    const data=serializeBackup(original)
    await saveBackup(file,data)
    assert.equal((await stat(file)).mode&0o777,0o600)
    assert.equal(await readBackup(file),data)
    await assert.rejects(saveBackup(file,'{}'),{code:'EEXIST'})
    await assert.rejects(saveBackup(wrong,data),/json/)
    await symlink(file,link)
    await assert.rejects(saveBackup(link,'{}'))
    await assert.rejects(readBackup(link))
    assert.equal(await readFile(file,'utf8'),data)
    await writeFile(file,Buffer.from([0xc3,0x28]))
    await assert.rejects(readBackup(file),/编码/)
    await truncate(file,16*1024*1024+1)
    await assert.rejects(readBackup(file),/16 MB/)
  } finally {await rm(dir,{recursive:true,force:true})}
})
