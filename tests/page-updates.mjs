// Exercise the renderer without the file watcher's quiet period. An
// independent full redraw supplies the expected DOM for every revision.
import {build} from 'esbuild'
import {chromium} from 'playwright-core'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import assert from 'node:assert/strict'

const renderer=await build({
  stdin:{contents:"import {readingPages} from './src/pages.ts';window.comparePages=readingPages",resolveDir:process.cwd()},
  format:'iife',platform:'browser',write:false,bundle:true,external:['mermaid','*.webp?inline'],
  define:{'import.meta.env.VITE_READING_PROFILE':'"0"'}
})
const scratch=await mkdtemp(join(tmpdir(),'moyue-pages-'))
let browser
try {
  const file=join(scratch,'comparison.html')
  await writeFile(file,'<!doctype html><meta charset="utf-8"><main id="automatic"></main><main id="manual"></main>')
  browser=await chromium.launch({executablePath:process.env.MOYUE_CHROMIUM,timeout:Number(process.env.MOYUE_TEST_TIMEOUT)||45000})
  const p=await browser.newPage()
  const issues=[]
  p.on('pageerror',err=>issues.push(String(err)))
  p.on('request',req=>{if(/^https?:/.test(req.url()))issues.push(req.url())})
  await p.goto(pathToFileURL(file).href)
  await p.addScriptTag({content:renderer.outputFiles[0].text})
  assert.deepEqual(issues,[])
  const result=await p.evaluate(()=>{
    const noop=()=>{}
    const auto=comparePages(document.querySelector('#automatic'),noop,noop)
    const manual=comparePages(document.querySelector('#manual'),noop,noop)
    const seed=20270101
    let state=seed
    const roll=n=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state%n}
    const passage='石桥那头有座小书亭，沿石阶向前走，先经过车站，再到湖边。'.repeat(5)
    const plain=i=>'第'+i+'段。'+passage
    const mixed=i=>['## 中途停靠 '+i,'> 要紧的事 **'+i+'**','**八点开馆** 别错过 '+i,
      '| 名称 | 开放时间 |\n| --- | --- |\n| 北门 | 8:00 |\n| 南门 | '+i+' |',
      '- [x] 值班\n- [ ] 预约 '+i,'-----','<p id="go-'+i+'">去北门。</p>',
      '<details><summary>章节 '+i+'</summary>有文字</details>','[下一站](#go-'+i+')',
      '```txt\n业务 '+i+'\n```','1. 第一个\n2. 第二个 '+i,plain(i)+'\n换行'][roll(12)]
    const counts={seed,iterations:0,kept:0,whole:0,anchors:0,targets:0,searches:0}
    function check(cond,label){if(!cond)throw Error('iteration '+counts.iterations+' '+label)}
    function doc(text){return {name:'路书.md',path:'/samples/路书.md',text}}
    // Verify the inclusive UTF-16 length and paragraph-count boundaries
    // with the same amount of text in both versions.
    function threshold(size,count,unchanged,shouldKeep) {
      const width=Math.floor((size-2*(count-1))/count)
      function file(tag) {
        const blocks=Array.from({length:count},(_,i)=>((i<unchanged?'原':tag)+i).padEnd(width,'段'))
        const text=blocks.join('\n\n').padEnd(size,'文')
        check(text.length===size,'fixture size')
        return doc(text)
      }
      const first=auto.show(file('甲'),false,'refresh')
      const paragraph=first.article.firstElementChild
      const second=auto.show(file('乙'),false,'update')
      check((paragraph===second.article.firstElementChild)===shouldKeep,'threshold '+[size,count,unchanged])
      check(second.article.isEqualNode(manual.show(file('乙'),false,'refresh').article),'boundary DOM')
    }
    threshold(16383,65,64,false)
    threshold(16384,65,64,true)
    threshold(1048576,65,64,true)
    threshold(1048577,65,64,false)
    threshold(24000,80,63,false)
    threshold(24000,128,64,true)
    threshold(24000,129,64,false)
    for(let batch=0;batch<20;batch++) {
      const arr=Array.from({length:200},(_,i)=>i%16===0?mixed(i):plain(i%8===1?0:i))
      const source=n=>doc('# 行程 '+n+'\n\n'+arr.join(n%7?'\n\n':'\n\n\n')+'\n\n校验项-'+n+'-止')
      let old=auto.show(source(0),false,'refresh')
      for(let n=1;n<=12;n++) {
        const count=1+roll(12)
        for(let i=0;i<count;i++){
          const ix=roll(arr.length)
          const value=roll(2)?mixed(n*100+i):plain(roll(300))
          switch(roll(5)){
            case 0:arr.splice(ix,1);break
            case 1:arr.splice(ix,0,value);break
            case 2:arr.splice(roll(arr.length),0,arr.splice(ix,1)[0]);break
            default:arr[ix]=value
          }
        }
        if(n===6) arr.splice(0,1,'## 开篇')
        if(n===10) arr.splice(-1,1,'<p id="end">最后一段</p>')
        if(n===12) arr.splice(0,arr.length,...Array.from({length:205},(_,k)=>plain(k+1000)))
        const data=source(n)
        const next=auto.show(data,false,'update')
        const fresh=manual.show(data,false,'refresh')
        counts.iterations++
        if(old.article===next.article) counts.kept++
        else counts.whole++
        check((n===12)===(old.article!==next.article),'unexpected refresh path')
        check(next.article.isEqualNode(fresh.article),'whole DOM differs')
        check(next.view.words===fresh.view.words,'words differ')
        const a=next.view.blocks,b=fresh.view.blocks
        check(JSON.stringify(a.snapshot)===JSON.stringify(b.snapshot),'block keys')
        check(JSON.stringify(a.slots)===JSON.stringify(b.slots),'slots')
        check(a.targets.length===b.targets.length,'targets')
        check(next.view.anchors.size===fresh.view.anchors.size,'anchor count')
        for(let i=0;i<a.targets.length;i++) {
          const current=a.targets[i]
          check(next.article.children[a.slots[i]].contains(current) && current.isEqualNode(b.targets[i]),'wrong review target')
          counts.targets++
        }
        for(const [key,el] of next.view.anchors) {
          check(next.article.contains(el) && el.isEqualNode(fresh.view.anchors.get(key)),'anchor disconnected')
          counts.anchors++
        }
        const found=next.indexed().matches(/校验项-\d+-止/g,10)
        check(found.length===1 && found[0].toString()==='校验项-'+n+'-止' && next.article.contains(found[0].startContainer),'search')
        counts.searches++
        old=next
      }
    }
    auto.clear()
    manual.clear()
    return counts
  })
  assert.deepEqual(issues,[])
  assert.equal(result.kept,220)
  assert.equal(result.whole,20)
  console.log('PASS renderer boundaries and seeded Markdown revisions',result)
  const continuous=await p.evaluate(async()=>{
    const panel=document.querySelector('#automatic')
    const deck=comparePages(panel,()=>{},()=>{})
    const observers=new Set()
    const observe=MutationObserver.prototype.observe
    MutationObserver.prototype.observe=function(node,options) {
      if(node.nodeName==='ARTICLE' && options?.characterData) observers.add(this)
      return observe.call(this,node,options)
    }
    const check=(condition,label)=>{if(!condition) throw Error(label)}
    const lines=Array.from({length:140},(_,i)=>'## 第 '+i+' 节\n\n'+'沿江步道向前，左侧是码头。'.repeat(10)+i)
    const article=n=>({path:'/馆/步道.md',name:'步道.md',text:[
      '# 第 '+n+' 稿',...(n%2?['## 第 6 节','临时提示。']:[]),...lines,
      '## **加粗标题**','末尾校对 '+n+' 次。'
    ].join('\n\n')})
    try {
      const first=deck.show(article(0),false)
      const title=first.view.headings[56].element
      const button=title.firstElementChild
      const initialIndex=first.indexed()
      let kept=0
      for(let n=1;n<=100;n++) {
        const next=deck.show(article(n),false,'update')
        check(first.article===next.article,'unexpected full redraw')
        const current=next.view.headings[56+n%2]
        if(current.element===title) kept++
        check(current.element.isConnected && current.title==='第 55 节','wrong heading')
        check(next.view.anchors.get(current.slug)===current.element,'remapped anchor')
        check(next.view.blocks.targets.includes(current.element),'review heading')
        const duplicate=next.view.headings[7+n%2]
        check(duplicate.title==='第 6 节' && next.view.anchors.get(duplicate.slug)===duplicate.element &&
          duplicate.slug===(n%2?'第-6-节-1':'第-6-节'),'duplicate slug')
        check(next.view.headings.at(-1).element.querySelector('strong')?.isConnected,'rich heading')
        if(n%2) await Promise.resolve()
        const index=next.indexed()
        const found=index.matches(/末尾校对 \d+ 次。/g,2)
        check(index!==initialIndex && found.length===1 && found[0].toString()==='末尾校对 '+n+' 次。','stale text index')
      }
      check(title.isConnected && title.firstElementChild===button,'detached plain heading')
      button.click()
      check(title.nextElementSibling.classList.contains('folded'),'fold lost')
      button.click()
      check(!title.nextElementSibling.classList.contains('folded'),'unfold lost')
      const old=observers.size
      const refreshed=deck.show(article(100),false,'refresh')
      check(!title.isConnected && refreshed.article!==first.article,'forced refresh')
      refreshed.indexed()
      return {kept,observers:old,afterRefresh:observers.size}
    } finally {
      MutationObserver.prototype.observe=observe
      deck.clear()
    }
  })
  assert.deepEqual(continuous,{kept:100,observers:1,afterRefresh:2})
  console.log('PASS continuous saves, heading identity, index lifetime and forced refresh',continuous)
  const layouts=await p.evaluate(()=>{
    const panel=document.querySelector('#automatic')
    const deck=comparePages(panel,()=>{},()=>{})
    const text='山'.repeat(16*1024)
    const show=(id,body=text,mode='open')=>deck.show({name:id+'.md',path:'/馆/'+id+'.md',text:body},false,mode).article
    const parked=()=>panel.querySelectorAll('article[aria-hidden=true]').length
    const result=[]
    // Cross each compact-layout boundary independently. A larger layout can
    // never share its space, regardless of the order of the two documents.
    for(const middle of ['水'.repeat(65536),'水'.repeat(65537),
      ('沿着河边一直向东走直到过了那座古桥。\n\n').repeat(1024),
      ('沿着河边一直向东走直到过了那座古桥。\n\n').repeat(1025)]) {
      const first=show('甲')
      const second=show('乙',middle)
      show('丙')
      result.push(parked())
      const share=result.at(-1)===2
      if((show('甲')===first)!==share) throw Error('Incorrect layout retained')
      if(second.isConnected!==share) throw Error('Mixed small and large layouts')
      deck.forget('/馆')
      if(parked()) throw Error('Directory invalidation did not release all layouts')
      deck.clear()
    }
    const first=show('甲'),second=show('乙')
    show('丙')
    if(show('乙',text,'refresh')===second || second.isConnected || !first.isConnected)
      throw Error('A full refresh must replace only its own layout')
    deck.clear()
    if(panel.children.length) throw Error('Retained a layout after clearing')
    return result
  })
  assert.deepEqual(layouts,[2,1,2,1])
  console.log('PASS retained layout bounds and invalidation',layouts)
  // Check what is present synchronously, while a fresh image read is still
  // pending. A reserved width is observable only on an exact, eligible hit.
  const cached=await p.evaluate(async()=>{
    const canvas=document.createElement('canvas')
    canvas.width=140
    canvas.height=70
    const blob=await new Promise(done=>canvas.toBlob(done))
    const bytes=new Uint8Array(await blob.arrayBuffer())
    let reads=0,checks=0
    const urls=new Set()
    const makeURL=URL.createObjectURL,revoke=URL.revokeObjectURL
    URL.createObjectURL=blob=>{
      const url=makeURL(blob)
      urls.add(url)
      return url
    }
    URL.revokeObjectURL=url=>{
      urls.delete(url)
      revoke(url)
    }
    window.reader={image:async()=>{reads++;return bytes}}
    const deck=comparePages(document.querySelector('#automatic'),()=>{},()=>{})
    const file={path:'/馆/游览.md',name:'游览.md',text:[
      '# 开馆时间','![地点](map.png)','<img src="map.png" width="80" alt="缩略图">',
      '<img src="map.png" height="77" alt="侧图">','![网络](https://example.invalid/photo.jpg)',
      '<details><summary>备注</summary>请勿拍照</details>','<script>window.unwanted=true</script>',
      '入口在路的尽头。'.repeat(3000)
    ].join('\n\n')}
    const check=async(expected,mode='open',doc=file)=>{
      const previous=reads
      const {article,view}=deck.show(doc,false,mode)
      const [img,thumb,side]=article.querySelectorAll('img')
      if(!!img.style.width!==expected || thumb.style.width || side.style.width ||
        thumb.getAttribute('width')!=='80' || side.getAttribute('height')!=='77')
        throw Error('Unexpected dimensions at '+checks)
      if(article.querySelector('script,details[open],img[src]') || window.unwanted ||
        !article.querySelector('button.load-image')) throw Error('Unexpected content at '+checks)
      article.querySelector('details').open=true
      await view.loaded
      if(reads-previous!==3 || img.naturalWidth!==140 || img.hasAttribute('style'))
        throw Error('Image did not finish at '+checks)
      checks++
    }
    await check(false)
    await check(true)
    await check(false,'refresh')
    await check(true)
    await check(false,'update')
    await check(false,'open',{...file,text:file.text.replace('入口','南门')})
    await check(false)
    deck.forget('/馆外')
    await check(true)
    deck.forget('/馆')
    await check(false)
    await check(true)
    deck.forget(file.path)
    await check(false)
    deck.clear()
    await check(false)
    deck.clear()
    if(urls.size) throw Error('Unreleased images after closing the mixed article')
    const album={...file,text:'![图](map.png)\n\n'+'公园里的石桥。'.repeat(3000)}
    const first=deck.show(album,false)
    await first.view.loaded
    const reopen=deck.show(album,false)
    if(reopen.article!==first.article || urls.size) throw Error('Expected a new photo in the current article')
    const newer=deck.show(album,false)
    if(newer.article===first.article) throw Error('Expected a fresh draw while a photo is pending')
    await Promise.all([newer.view.loaded,reopen.view.loaded])
    if(urls.size!==1 || !urls.has(newer.article.querySelector('img').src)) throw Error('Stale image after rapid opens')
    deck.forget(file.path)
    const forgotten=deck.show(album,false)
    if(forgotten.article===newer.article || forgotten.article.querySelector('img').style.width)
      throw Error('Kept a forgotten article or dimensions')
    await forgotten.view.loaded
    window.reader.image=async()=>{reads++;throw Error('read failed')}
    const missing=deck.show(album,false)
    await missing.view.loaded
    if(!missing.article.querySelector('.img-error') || urls.size) throw Error('Missing local image fallback')
    window.reader.image=async()=>{reads++;return bytes}
    const restored=deck.show(album,false)
    await restored.view.loaded
    if(restored.article.querySelector('img')?.naturalHeight!==70) throw Error('Failed to reopen a repaired image')
    deck.clear()
    // A live update may borrow the last decoded dimensions for the same
    // local path. Never carry a source that disappeared from the last draft.
    let revisions=0
    const reserve=async(expected,source='map.png',mode='update',path=album.path)=>{
      const text=album.text.replace('map.png',source)+'\n\n第 '+(++revisions)+' 稿'
      const page=deck.show({...album,path,text},false,mode)
      const img=page.article.querySelector('img')
      if(!!img.style.width!==expected || img.hasAttribute('src') || urls.size)
        throw Error('Stale photo or wrong size on revision '+revisions)
      await page.view.loaded
      if(page.article.isConnected && (img.naturalWidth!==140 || img.hasAttribute('style') || urls.size!==1))
        throw Error('Updated image not ready on revision '+revisions)
    }
    await reserve(false,'map.png','open')
    await reserve(true)
    await reserve(false,'new.png')
    await reserve(false)
    await reserve(false,'map.png','refresh')
    await reserve(true)
    await reserve(false,'map.png','update','/分馆/游览.md')
    await reserve(false)
    await reserve(false,'map.png','open')
    await Promise.all([reserve(true),reserve(false)])
    deck.forget('/馆')
    await reserve(false)
    deck.clear()
    // Bound the number of images separately from the number of distinct
    // filenames. Every read gets a fresh blob, even for a repeated filename.
    const boundaries=[]
    const batch=async(sources,reuse,reserved)=>{
      const doc={...album,text:sources.map(src=>'![图]('+src+')').join('\n\n')+'\n\n'+'公园里的石桥。'.repeat(3000)}
      const original=deck.show(doc,false)
      await original.view.loaded
      const old=[...urls]
      if(old.length!==sources.filter(src=>!src.startsWith('data:')).length) throw Error('Missing blob URLs')
      const again=deck.show(doc,false)
      const photos=Array.from(again.article.querySelectorAll('img'))
      if((original.article===again.article)!==reuse || photos.length!==sources.length ||
        photos.filter(img=>img.style.width).length!==reserved || old.some(url=>urls.has(url)))
        throw Error('Unexpected image reuse for batch '+boundaries.length)
      await again.view.loaded
      if(photos.some(img=>!img.naturalWidth || img.hasAttribute('style')) || urls.size!==old.length)
        throw Error('Image batch did not finish')
      deck.clear()
      if(urls.size) throw Error('Image batch left live URLs')
      boundaries.push(photos.length)
    }
    const maps=Array.from({length:65},(_,i)=>i+'.png')
    await batch(maps.slice(0,64),true,64)
    await batch(maps,false,64)
    await batch(Array(65).fill('map.png'),false,65)
    await batch(['map.png',canvas.toDataURL()],false,1)
    const svg=new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="14" height="7"/>')
    window.reader.image=async()=>{reads++;return svg}
    await batch(['map.svg'],false,0)
    URL.createObjectURL=makeURL
    URL.revokeObjectURL=revoke
    return {reads,checks,revisions,boundaries,live:urls.size}
  })
  assert.deepEqual(cached,{reads:446,checks:12,revisions:12,boundaries:[64,65,65,2,1],live:0})
  assert.deepEqual(issues,[])
  console.log('PASS repeated local reads, sanitization, consent and cache lifetime',cached)
} finally {
  await browser?.close()
  await rm(scratch,{recursive:true,force:true})
}
