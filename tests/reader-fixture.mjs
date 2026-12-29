import {fixture} from './editor-fixture.mjs'

export async function reader(name){
  const f=await fixture(name)
  f.start=async(path)=>{
    await f.launch(path)
    await f.p.emulateMedia({reducedMotion:'reduce'})
  }
  f.paragraph=text=>f.p.locator('main article:not([aria-hidden]) p',{hasText:text}).first()
  f.height=text=>f.paragraph(text).evaluate(p=>p.getBoundingClientRect().top-document.querySelector('main').getBoundingClientRect().top)
  f.scrollTo=async(text,y=34)=>{
    await f.paragraph(text).evaluate((p,y)=>{
      const main=p.closest('main')
      main.scrollTop+=p.getBoundingClientRect().top-main.getBoundingClientRect().top-y
    },y)
    await f.p.waitForTimeout(320)
  }
  f.select=async(text,phrase=text)=>{
    const p=f.paragraph(text)
    await p.scrollIntoViewIfNeeded()
    await p.evaluate((p,phrase)=>{
      const node=Array.from(p.childNodes).find(n=>n.nodeType===Node.TEXT_NODE && n.nodeValue.includes(phrase))
      const from=node.nodeValue.indexOf(phrase)
      getSelection().setBaseAndExtent(node,from,node,from+phrase.length)
      p.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}))
    },phrase)
    await f.see('#selection')
  }
  f.note=async(text,note,feedback=false)=>{
    await f.select(text)
    await f.click('#selection .annotate')
    await f.p.fill('#note textarea',note)
    if(feedback) await f.p.check('#note input[type=checkbox]')
    await f.shortcut('Enter')
    await f.hide('#note')
  }
  return f
}
