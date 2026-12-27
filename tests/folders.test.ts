import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtemp, readFile, writeFile, mkdir, symlink, rm, realpath } from 'node:fs/promises'
import { Folders, changeFile, folderEntries, inside, isMarkdown } from '../native/folders'

const base = await realpath(await mkdtemp(join(tmpdir(),'moyue-folders-')))
const notes = join(base,'读书 笔记')
const file = join(notes,'小记.MD')
const outside = join(base,'读书 笔记2')
await mkdir(outside)
await mkdir(notes)
await Promise.all(['小记.MD','1.md','2.mkd','10.markdown','a.txt','b.png','a.md.bak','pdf','test.md.txt']
  .map(name=>writeFile(join(notes,name),'# title')))
await Promise.all(['子目录','.git','图片.photoslibrary','Demo.app'].map(name=>mkdir(join(notes,name))))
await symlink(notes,join(notes,'loop'))
await symlink(file,join(notes,'链接.md'))
await symlink(outside,join(notes,'escape'))
after(()=>rm(base,{recursive:true,force:true}))

test('only Markdown extensions, case insensitive, excludes plain text',()=>{
  for (const ext of ['md','mD','MARKDOWN','mkdn','mdown','mdwn','mdtxt','mkd']) assert.ok(isMarkdown('file.'+ext))
  for (const ext of ['txt','mdx','html','pdf','md.txt','md~','']) assert.ok(!isMarkdown('a.'+ext))
})
test('one level in natural order, directories first, no symlinks, packages or dot directories',async()=>{
  const entries = await folderEntries(notes)
  assert.deepEqual(entries.map(item=>item.name),['子目录','1.md','2.mkd','10.markdown','小记.MD'])
  assert.equal(entries[0].directory,true)
  assert.deepEqual(await folderEntries(entries[0].path),[])
})
test('folder scope rejects other roots, path prefix collisions and symlink escapes',async()=>{
  const store=new Folders([notes],()=>{})
  assert.ok(!inside(notes,outside))
  assert.ok(await store.allowsFile(file))
  assert.ok(!await store.allowsFile(join(notes,'a.txt')))
  assert.ok(!await store.allowsFile(join(notes,'链接.md')))
  for (const path of [base,outside,join(notes,'escape'),join(notes,'loop'),'relative'])
    assert.ok('error' in await store.list(path))
  store.keepVisible([])
})
test('duplicate and nested roots are independent, closing never deletes files',async()=>{
  const store = new Folders(null,()=>{})
  const sub = join(notes,'子目录')
  await store.add([notes,sub,notes])
  assert.deepEqual(store.paths(),[notes,sub])
  store.remove(notes)
  assert.ok('entries' in await store.list(sub))
  assert.ok('error' in await store.list(notes))
  assert.equal((await folderEntries(notes)).length,5)
  store.remove(sub)
})
test('missing root and invalid folder selection are recoverable',async()=>{
  const missing = join(base,'missing')
  const store = new Folders([null,missing],()=>{})
  assert.ok('error' in await store.list(missing))
  await assert.rejects(store.add([notes,file]))
  assert.deepEqual(store.paths(),[missing])
})

test('file changes stay in the opened folder, preserve content and never overwrite siblings',async()=>{
  const root=join(base,'manage')
  await mkdir(root)
  const folders=new Folders([root],()=>{})
  const path=join(root,'a.md'),target=join(root,'b.md')
  await writeFile(path,'first')
  await writeFile(target,'second')
  const trashed:string[]=[]
  const trash=async(p:string)=>{trashed.push(p)}
  await assert.rejects(changeFile(folders,path,'b.md',trash),/同名/)
  for(const name of ['../other.md','x.txt','folder/file.md','']) await assert.rejects(changeFile(folders,path,name,trash))
  await assert.rejects(changeFile(folders,file,null,trash))
  const shortcut=join(root,'link.md')
  await symlink(file,shortcut)
  await assert.rejects(changeFile(folders,shortcut,null,trash))
  const renamed=await changeFile(folders,path,'新文档.md',trash)
  assert.equal(await readFile(renamed,'utf8'),'first')
  assert.equal(await readFile(target,'utf8'),'second')
  await assert.rejects(readFile(path))
  assert.equal(await changeFile(folders,renamed,null,trash),'')
  assert.deepEqual(trashed,[renamed])
})
