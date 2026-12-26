import {test,type TestContext} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {syncBuiltinESMExports} from 'node:module'
import fs from 'node:fs/promises'
import {chmod,link,lstat,mkdtemp,readFile,readdir,rename,rm,symlink,utimes,writeFile} from 'node:fs/promises'
import {encode} from 'iconv-lite'
import {blank,DraftStore,hasChanged,markdownPath,openSource,saveSource,writingError} from '../native/writer'
import {documentLimitMiB,readDocument} from '../native/files'

async function profile(t:TestContext) {
  const dir=await mkdtemp(join(tmpdir(),'moyue-writer-'))
  t.after(async()=>{
    assert.deepEqual((await readdir(dir)).filter(name=>name.startsWith('.moyue-')),[])
    await rm(dir,{recursive:true,force:true})
  })
  return dir
}

test('creating Markdown keeps Unicode, emoji, whitespace and final newlines, even for an empty note',async t=>{
  const folder=await profile(t)
  const target=join(folder,'我的 试验 📝')
  const text='# 你好  \n\n\t 一个笔记\n\n'
  const saved=await saveSource(blank(),text,target)
  assert.equal(saved.file.path,target+'.md')
  assert.equal(await readFile(target+'.md','utf8'),text)
  assert.equal(await hasChanged(saved),false)
  const empty=await saveSource(blank(),'',join(folder,'空.MD'))
  assert.equal((await readDocument(empty.file.path)).text,'')
  const next=await saveSource(saved,'新内容')
  assert.equal(await hasChanged(saved),true)
  assert.equal(await hasChanged(next),false)
})

test('disallow non-Markdown targets, paths without an absolute location and embedded binary data',async t=>{
  const dir=await profile(t)
  for(const name of ['a.txt','a.html','foo.png','test.md.sh']) {
    const path=join(dir,name)
    await assert.rejects(saveSource(blank(),'text',path))
    await assert.rejects(openSource(path))
  }
  assert.throws(()=>markdownPath('relative.md'))
  assert.throws(()=>markdownPath(''))
  const path=join(dir,'文档.md')
  for(const bad of ['a\0b','\ud800','\r']) await assert.rejects(saveSource(blank(),bad,path))
  assert.deepEqual(await readdir(dir),[])
})

test('preserve UTF-8 BOM, UTF-16 LE/BE, GB18030 and CRLF, CR and LF on disk',async t=>{
  const dir=await profile(t)
  const text='欢迎 Café'
  const after='你好·墨阅 🦊'
  const formats=[
    (s:string)=>Buffer.from(s),
    (s:string)=>Buffer.from('\ufeff'+s),
    (s:string)=>Buffer.from('\ufeff'+s,'utf16le'),
    (s:string)=>Buffer.from('\ufeff'+s,'utf16le').swap16(),
    (s:string)=>encode(s,'gb18030')
  ]
  for(const [i,bytes] of formats.entries()) for(const ending of ['\r\n','\r','\n']) {
    const path=join(dir,'note.markdown')
    await writeFile(path,bytes(text+ending+text))
    const opened=await openSource(path)
    assert.equal(opened.text,text+'\n'+text)
    assert.equal(opened.file.encoding,['UTF-8','UTF-8','UTF-16LE','UTF-16BE','GB18030'][i])
    assert.equal(opened.file.bom,[false,true,true,true,false][i])
    const result=await saveSource(opened,after+'\n'+text+'\n')
    assert.deepEqual(await readFile(path),bytes(after+ending+text+ending))
    assert.equal((await openSource(path)).text,after+'\n'+text+'\n')
    assert.equal(await hasChanged(result),false)
  }
})

test('mixed endings are detected and normalize predictably while Save As produces independent UTF-8',async t=>{
  const dir=await profile(t)
  const path=join(dir,'示例.mdown')
  const original=Buffer.from('\ufeff甲\r\n乙\r\n丙\n丁','utf16le')
  await writeFile(path,original)
  const source=await openSource(path)
  assert.equal(source.file.mixed,true)
  assert.equal(source.file.ending,'CRLF')
  const copy=await saveSource(source,source.text,join(dir,'副本.md'))
  assert.equal(copy.file.mixed,false)
  assert.equal(copy.file.encoding,'UTF-8')
  assert.deepEqual(await readFile(path),original)
  assert.equal(await readFile(copy.file.path,'utf8'),'甲\r\n乙\r\n丙\r\n丁')
})

test('detect changes even with same size and mtime, keep both versions, reject stale writes',async t=>{
  const dir=await profile(t)
  const path=join(dir,'shared.md')
  await writeFile(path,'旧内容')
  const opened=await openSource(path)
  const info=await lstat(path)
  await writeFile(path,'新内容')
  await utimes(path,info.atime,info.mtime)
  assert.equal(await hasChanged(opened),true)
  await assert.rejects(saveSource(opened,'other'),e=>writingError(e).conflict===true)
  await saveSource(opened,'other',join(dir,'copy.md'))
  assert.equal(await readFile(path,'utf8'),'新内容')
  await rename(path,path+'.backup')
  await assert.rejects(saveSource(opened,'回写'),e=>writingError(e).conflict===true)
  assert.equal(await hasChanged(opened),true)
  await assert.rejects(lstat(path))
})

test('Save As never replaces a file, including two racing creates, symlinks and hard links',async t=>{
  const dir=await profile(t)
  const path=join(dir,'note.md')
  const attempts=await Promise.allSettled(['one','two'].map(s=>saveSource(blank(),s,path)))
  assert.equal(attempts.filter(v=>v.status==='fulfilled').length,1)
  const text=await readFile(path,'utf8')
  assert.ok(['one','two'].includes(text))
  const source=await openSource(path)
  await assert.rejects(saveSource(source,'replace',path))
  const alias=join(dir,'alias.md')
  await symlink(path,alias)
  await assert.rejects(saveSource(await openSource(alias),'replace'))
  await assert.rejects(saveSource(blank(),'replace',alias))
  await link(path,path+'.md')
  await assert.rejects(saveSource(source,'replace'))
  assert.equal(await readFile(path,'utf8'),text)
  assert.ok((await lstat(alias)).isSymbolicLink())
})

test('on volumes without hard links, fallback creation still refuses to replace an existing document',async t=>{
  const dir=await profile(t)
  const path=join(dir,'外接盘.md')
  const mock=t.mock.method(fs,'link',async()=>{
    throw Object.assign(new Error('hard links unavailable'),{code:'ENOTSUP'})
  })
  syncBuiltinESMExports()
  try {
    const doc=await saveSource(blank(),'第一份',path)
    assert.equal(await hasChanged(doc),false)
    await assert.rejects(saveSource(blank(),'同名文件',path),e=>writingError(e).error.includes('同名'))
    assert.equal(mock.mock.callCount(),2)
    assert.equal(await readFile(path,'utf8'),'第一份')
  } finally {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
})

test('preserve permissions, reject read-only files and oversized content, do not truncate',async t=>{
  const dir=await profile(t)
  const path=join(dir,'a.md')
  await writeFile(path,'note')
  await chmod(path,0o640)
  const attr='app.moyue.editor-test'
  if(process.platform==='darwin') execFileSync('/usr/bin/xattr',['-w',attr,'keep',path])
  const opened=await openSource(path)
  const inode=(await lstat(path)).ino
  const source=await saveSource(opened,'saved')
  assert.notEqual((await lstat(path)).ino,inode)
  assert.equal((await lstat(path)).mode&0o777,0o640)
  if(process.platform==='darwin')
    assert.equal(execFileSync('/usr/bin/xattr',['-p',attr,path],{encoding:'utf8'}).trim(),'keep')
  await assert.rejects(saveSource(source,'字'.repeat(1024*1024*documentLimitMiB/3+1)),/超过/)
  await chmod(path,0o444)
  await assert.rejects(saveSource(source,'overwrite'),/只读/)
  assert.equal(await readFile(path,'utf8'),'saved')
})

test('an interrupted write, a late external edit and a failed commit leave no partial file',async t=>{
  const folder=await profile(t)
  const file=join(folder,'保存测试.md')
  const original='完好的原文'
  await writeFile(file,original)
  const source=await openSource(file)
  const open=fs.open
  let fault:'space'|'rename'|'concurrent'='space'
  let intercepted=0
  // Inject failures at the file-system boundary. All writes and reads outside
  // the single temporary staging file still use the real local file system.
  t.mock.method(fs,'open',async(...args:Parameters<typeof open>)=>{
    const handle=await open(...args)
    if(args[1]!=='wx' || !String(args[0]).startsWith(join(folder,'.moyue-'))) return handle
    intercepted++
    if(fault==='space') {
      t.mock.method(handle,'writeFile',async()=>{
        await handle.write('partial')
        throw Object.assign(new Error('ENOSPC'),{code:'ENOSPC'})
      })
    } else if(fault==='concurrent') {
      const sync=handle.sync.bind(handle)
      t.mock.method(handle,'sync',async()=>{
        await sync()
        await writeFile(file,'外部程序的修改')
      })
    }
    return handle
  })
  const rename=fs.rename
  t.mock.method(fs,'rename',async(...args:Parameters<typeof rename>)=>{
    if(fault==='rename' && args[1]===file) throw Object.assign(new Error('EIO'),{code:'EIO'})
    return rename(...args)
  })
  syncBuiltinESMExports()
  try {
    await assert.rejects(saveSource(source,'第一稿'),e=>writingError(e).error.includes('磁盘空间不足'))
    assert.equal(await readFile(file,'utf8'),original)
    fault='rename'
    await assert.rejects(saveSource(source,'第二稿'),{code:'EIO'})
    assert.equal(await readFile(file,'utf8'),original)
    fault='concurrent'
    await assert.rejects(saveSource(source,'第三稿'),e=>writingError(e).conflict===true)
    assert.equal(await readFile(file,'utf8'),'外部程序的修改')
    assert.equal(intercepted,3)
  } finally {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
  assert.deepEqual(await readdir(folder),['保存测试.md'])
})

test('draft replacement is private, atomic, bounded and independent of source; cleanup is idempotent',async t=>{
  const dir=await profile(t)
  const path=join(dir,'a.md')
  const source=await saveSource(blank(),'saved',path)
  const store=new DraftStore(join(dir,'draft.json'))
  const record={path,folder:dir,base:source.base,text:'unsaved',cursor:7}
  assert.equal(await store.read(),null)
  await store.put(record)
  assert.equal((await lstat(store.path)).mode&0o777,0o600)
  assert.deepEqual(await store.read(),record)
  await store.put({...record,text:'新'})
  assert.deepEqual(await store.read(),{...record,text:'新',cursor:1})
  await store.clear()
  await store.clear()
  assert.equal(await store.read(),null)
  assert.equal(await readFile(path,'utf8'),'saved')
})

test('corrupt or untrusted recovery input fails safely without following links',async t=>{
  const dir=await profile(t)
  const path=join(dir,'recovery.json')
  const store=new DraftStore(path)
  for(const invalid of ['{','{}',JSON.stringify({path:'../escape.md',text:'oops',folder:dir})]) {
    await writeFile(path,invalid)
    await assert.rejects(store.read(),/保留/)
    assert.equal(await readFile(path,'utf8'),invalid)
  }
  await rm(path)
  const local=join(dir,'local.md')
  await writeFile(local,'document')
  await symlink(local,path)
  await assert.rejects(store.read())
  await store.clear()
  assert.equal(await readFile(local,'utf8'),'document')
})
