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
} finally {
  await browser?.close()
  await rm(scratch,{recursive:true,force:true})
}
