import {test} from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtemp,realpath,mkdir,rename,readFile,writeFile,rm,symlink} from 'node:fs/promises'
import {setTimeout as pause} from 'node:timers/promises'
import {SearchIndex,search} from '../native/search'
import {probes,possible,signature} from '../native/search-filter'
import {readDocument} from '../native/files'

test('a substring in a file must never be filtered out, including UTF-16 surrogate pairs',()=>{
  const text='清风一页 📚 A≈B École Straße Iİ 🚞 y\\n\" literal symbols *.'+
    Array.from({length:100},(_,i)=>String.fromCodePoint(0x4e00+i*317)).join('')
  const lower=text.toLowerCase()
  const bits=signature(lower)!
  for(let at=0;at<lower.length;at++) for(let n=1;n<=16;n++) {
    const q=lower.slice(at,at+n)
    assert.ok(possible(bits,probes(q)),q)
  }
  assert.ok(!possible(bits,probes('不存在的关键短语')))
  assert.equal(signature('x'.repeat(65537)),undefined)
})

async function fixture(fn:(root:string,index:SearchIndex,count:()=>number)=>Promise<void>,limit?:number) {
  const dir=await realpath(await mkdtemp(join(tmpdir(),'moyue-index-')))
  const root=join(dir,'docs')
  let reads=0
  const index=new SearchIndex(async p=>{reads++;return (await readDocument(p)).text},limit)
  try {
    await mkdir(join(root,'专题'),{recursive:true})
    for(let i=0;i<100;i++) {
      const text='# 春日游记 '+i+'\n\n湖边散步，风自南来。\n\n记录 '+i+' 共 12 页。'
      await writeFile(join(root,'篇'+i+'.md'),text)
    }
    await writeFile(join(root,'专题','索引.MD'),'# 山水\n\n读书 读书\n读书 收获')
    await fn(root,index,()=>reads)
  } finally {
    index.clear()
    await rm(dir,{recursive:true,force:true})
  }
}
const running=()=>false

test('different keywords and a reordered recent list reuse filters without caching exact hits',async()=>{
  await fixture(async(root,index,count)=>{
    const run=(q:string,known:string[]=[])=>index.run([root],known,q,true,running)
    assert.deepEqual(await run('不会匹配的词'),[])
    const first=count()
    assert.equal(first,101)
    const path=join(root,'篇27.md')
    const result=await run('记录 27 共',[path,path])
    assert.deepEqual(result.map(r=>r.path),[path])
    assert.ok(count()-first<10)
    const prev=count()
    assert.deepEqual(await run('记录 27 共',[path]),result)
    assert.ok(count()>prev,'a potential hit is verified from disk')
    const words=await run('读书')
    assert.deepEqual(words.map(r=>r.nth),[0,2])
    assert.equal((await run('春日')).length,100)
    assert.equal((await index.run([root],[],'天',false,running)).length,0)
  })
})

test('content changes, atomic replacements, additions, deletions and symlinks in a collapsed folder',async()=>{
  await fixture(async(root,index)=>{
    const sub=join(root,'专题')
    const doc=join(sub,'索引.MD')
    const run=(q:string)=>index.run([root],[],q,true,running)
    const until=async(q:string,expected:number)=>{
      for(let attempts=0;attempts<80;attempts++) {
        if((await run(q)).length===expected) return
        await pause(50)
      }
      assert.fail('index did not converge for '+q)
    }
    await run('初始化')
    await writeFile(doc,'# 目录已更新\n\n浅水湾')
    await until('浅水湾',1)
    await writeFile(doc+'.tmp','# 第二版\n\n新内容')
    await rename(doc+'.tmp',doc)
    await until('新内容',1)
    await until('浅水湾',0)
    const newFile=join(sub,'新增.md')
    await writeFile(newFile,'# 检索最新笔记')
    await until('最新笔记',1)
    await rm(newFile)
    await until('最新笔记',0)
    const outside=join(root,'..','外部.md')
    await writeFile(outside,'# 不应在结果出现')
    await symlink(outside,join(sub,'链接.md'))
    await pause(200)
    assert.deepEqual(await run('不应在结果出现'),[])
    assert.deepEqual(await index.run([],[],'新内容',true,running),[])
    assert.equal(await readFile(doc,'utf8'),'# 第二版\n\n新内容')
  })
})

test('unwatched volumes never reuse filters and large files remain searchable',async()=>{
  await fixture(async(root,index,count)=>{
    const run=(q:string)=>index.run([root],[],q,true,running)
    await run('无此词组')
    const n=count()
    await writeFile(join(root,'篇0.md'),'x'.repeat(65537)+'最后一行')
    assert.equal((await run('最后一行')).length,1)
    assert.equal(count(),2*n)
  },0)
})

test('limits, encodings, cancellation and parity with direct traversal',async()=>{
  await fixture(async(root,index)=>{
    await writeFile(join(root,'例子.md'),'\ufeff'+Array(12).fill('甲甲甲').join('\r\n'),'utf16le')
    await writeFile(join(root,'编码.markdown'),Buffer.from('d6d0cec4','hex'))
    await writeFile(join(root,'不可读.md'),Buffer.of(0,1,2))
    const run=(q:string)=>index.run([root],[],q,true,running)
    assert.deepEqual((await run('甲')).map(h=>h.nth),[0,3,6,9,12])
    assert.equal((await run('中文')).length,1)
    for(const q of ['甲','中','12 页','记录 3','共 12','风自南来','不存在的短语'])
      assert.deepEqual(await run(q),await search([root],[],q,true,running))
    let i=0
    assert.deepEqual(await index.run([root],[],'风',true,()=>++i>10),[])
    assert.equal((await run('风')).length,100)
    index.clear()
    assert.equal((await run('中文')).length,1)
  })
})
