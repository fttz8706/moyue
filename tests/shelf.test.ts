import {after, test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,mkdir,writeFile,rm,symlink,realpath} from 'node:fs/promises'
import {Folders,folderEntries} from '../native/folders'
import {SearchIndex,search} from '../native/search'
import {readDocument} from '../native/files'

const base=await realpath(await mkdtemp(join(tmpdir(),'moyue-shelf-')))
after(()=>rm(base,{recursive:true,force:true}))
const root=join(base,'游记'),sub=join(root,'行程'),empty=join(root,'空目录'),far=join(sub,'山谷')
const file=join(far,'湖畔清晨.MD')
for(const d of [empty,far,join(root,'Demo.app'),join(root,'.git')]) await mkdir(d,{recursive:true})
for(const path of [join(root,'Demo.app'),join(root,'.git')])await writeFile(join(path,'忽略.md'),'湖水')
for(const [path,contents] of [
  [file,'# 早安\n\n湖水 晨光\n\n又见晨光\n\n水面平静'],
  [join(root,'重庆夜景.md'),'夜色\n\n湖水 晨光'],
  [join(root,'湖畔 2026 札记.md'),'平静的夜晚'],
  [join(root,'hpqc.md'),'晨光'],
  [join(empty,'文字.txt'),'清晨']
])await writeFile(path,contents)
await symlink(root,join(root,'循环'))
await symlink(file,join(empty,'跳转.md'))

test('recursive counts deduplicate nested roots, omit symlinks and keep inaccessible subtrees unknown',async()=>{
  const missing=join(base,'已移动')
  const folders=new Folders([root,sub,missing],()=>{})
  try {
    const report=await folders.counts(true)
    assert.equal(report?.partial,true)
    const counts=new Map(report?.counts)
    assert.equal(counts.get(root),4)
    assert.equal(counts.get(far),1)
    assert.equal(counts.get(sub),1)
    assert.equal(counts.get(empty),0)
    assert.equal(counts.size,4)
    assert.equal(counts.has(missing),false)
    const pending=folders.counts(true)
    assert.equal(await folders.counts(false),null)
    assert.equal(await pending,null)
    folders.remove(root)
    const fresh=new Map((await folders.counts(true))?.counts)
    assert.equal(fresh.size,2)
    assert.equal(fresh.get(sub),1)
  } finally {await folders.counts(false);folders.keepVisible([])}
})
test('reading metadata is optional and scope never enters hidden, bundle, parent or unrelated paths',async()=>{
  const folders=new Folders([root],()=>{})
  assert.ok(folders.allowsScope(root) && folders.allowsScope(far))
  for(const path of [base,root+'2',root+'/../游记',join(root,'Demo.app'),join(root,'.git'),'relative'])
    assert.equal(folders.allowsScope(path),false)
  const plain=await folderEntries(far),details=await folderEntries(far,true)
  assert.equal(plain[0].size,undefined)
  assert.equal(details[0].size,Buffer.byteLength((await readDocument(file)).text))
  assert.ok(details[0].modified!>0)
})
test('Latin prefixes win over pinyin initials, mixed file names and polyphonic words are searchable',async()=>{
  const run=(key:string)=>search([root],[],key,false,()=>false)
  assert.deepEqual((await run('HPQC')).map(i=>i.path),[join(root,'hpqc.md'),file])
  assert.deepEqual((await run('cQyj')).map(i=>i.path),[join(root,'重庆夜景.md')])
  assert.deepEqual((await run('札记 hp')).map(i=>i.path),[join(root,'湖畔 2026 札记.md')])
  assert.deepEqual((await run('2026 湖畔')).map(i=>i.path),[join(root,'湖畔 2026 札记.md')])
})
test('numbered notes keep the right initial for a whole phrase and the right suffix for each file',async()=>{
  const notes=join(base,'日记')
  await mkdir(notes)
  const files=['重庆夜景-001.md','重庆夜景 002.md','重庆夜景_003.md','重庆夜景2026.10.02.md','音乐合集 12.md','会议记录-001.md']
  for(const f of files) await writeFile(join(notes,f),'')
  const index=new SearchIndex(()=>{throw new Error('name search cannot read the body')})
  try {
    const run=async(q:string)=>(await index.run([notes],[],q,false,()=>false)).map(hit=>hit.path)
    assert.deepEqual(await run('cqyj002'),[join(notes,files[1])])
    assert.deepEqual(await run('cqyj003'),[join(notes,files[2])])
    assert.deepEqual(await run('cqyj20261002'),[join(notes,files[3])])
    assert.deepEqual(await run('yyhj12'),[join(notes,files[4])])
    assert.deepEqual(await run('hyjl001'),[join(notes,files[5])])
    assert.deepEqual(new Set(await run('cqyj')),new Set(files.slice(0,4).map(f=>join(notes,f))))
  } finally {index.clear()}
})
test('all keywords may span paragraphs, exact phrase mode stays literal and matches are independently verified',async()=>{
  const index=new SearchIndex(async p=>(await readDocument(p)).text)
  try {
    const run=(q:string,multi=true)=>index.run([root],[],q,true,()=>false,multi)
    assert.deepEqual(await run('晨光 平静',false),[])
    const hits=await run('晨光  平静 晨光')
    assert.deepEqual(hits.map(x=>[x.path,x.term,x.nth]),[[file,'晨光',0],[file,'晨光',1]])
    assert.equal((await run('平静 晨光')).length,1)
    assert.equal((await run('晨光 夜色')).length,1)
    assert.deepEqual(await run('晨光 夜色 不存在'),[])
    assert.deepEqual(await run('晨光'),await run('晨光',false))
    assert.deepEqual(await run('晨光 平静'),await search([root],[],'晨光 平静',true,()=>false,true))
  } finally {index.clear()}
})
