import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readingCache} from '../src/reading-cache'

const long='山'.repeat(16*1024)
const path='/游记/春.md'

test('only the same path and exact long text can reuse parsed Markdown',()=>{
  let parsed=0
  const cache=readingCache(text=>{parsed++;return [{tag:'p',text}]})
  const first=cache.read(path,long)
  first.sizes!.set('湖.png',{width:300,height:200})
  assert.equal(cache.read(path,long),first)
  assert.equal(parsed,1)
  assert.notEqual(cache.read('/游记/冬.md',long),first)
  const next=cache.read(path,'水'+long.slice(1))
  assert.notEqual(next,first)
  assert.equal(next.sizes?.size,0)
  assert.notEqual(cache.read(path,long),first)
  assert.equal(parsed,4)
  const reload=cache.read(path,long,true)
  assert.equal(parsed,5)
  assert.equal(cache.read(path,long),reload)
  assert.equal(parsed,5)
})

test('short, oversized, anonymous and failed reads leave no stale entry',()=>{
  const cache=readingCache(text=>{
    if(text.startsWith('!')) throw Error('parse')
    return text
  })
  for(const text of [long.slice(1),'','水'.repeat(1024*1024+1)]) {
    const old=cache.read(path,long)
    assert.notEqual(cache.read(path,text),cache.read(path,text))
    assert.notEqual(cache.read(path,long),old)
  }
  assert.notEqual(cache.read('',long),cache.read('',long))
  const last=cache.read(path,long)
  assert.throws(()=>cache.read(path,'!'+long),/parse/)
  assert.notEqual(cache.read(path,long),last)
})

test('least recently read plans are evicted and closing a folder forgets only its files',()=>{
  const cache=readingCache(text=>text)
  const a=cache.read(path,long),b=cache.read('/游记/夏.md',long)
  const other=cache.read('/游记二/春.md',long)
  cache.read('/游记/秋.md',long)
  assert.equal(cache.read(path,long),a)
  cache.read('/游记/冬.md',long)
  assert.equal(cache.read('/游记二/春.md',long),other)
  assert.notEqual(cache.read('/游记/夏.md',long),b)
  assert.equal(cache.read(path,long),a)
  cache.forget(file=>file.startsWith('/游记/'))
  assert.notEqual(cache.read(path,long),a)
  assert.equal(cache.read('/游记二/春.md',long),other)
  cache.forget(()=>true)
  assert.notEqual(cache.read('/游记二/春.md',long),other)
})

test('both source and output count towards the budget, including fragmented or expanded markup',()=>{
  const full=long.repeat(64)
  const cache=readingCache(text=>text==='大'+long?'x'.repeat(4*1024*1024):
    text==='碎'+long?Array<string>(16385).fill(''):text)
  const a=cache.read(path,full)
  const b=cache.read('b',full)
  assert.equal(cache.read(path,full),a)
  for(const text of ['大'+long,'碎'+long])
    assert.notEqual(cache.read('other',text),cache.read('other',text))
  assert.equal(cache.read('b',full),b)
  cache.read('c',long)
  assert.equal(cache.read('b',full),b)
  assert.notEqual(cache.read(path,full),a)
})
