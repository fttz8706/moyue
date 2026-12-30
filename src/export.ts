import type {DocumentView} from './render'
import {el} from './ui'

// Encode the same pixels that the reader inspected, without rendering the
// source document a second time or copying it to a temporary HTML file.
export async function saveCard(canvas:HTMLCanvasElement) {
  const png=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'))
  if(!png) throw new Error('PNG encoding failed')
  return window.reader.exportCard(new Uint8Array(await png.arrayBuffer()))
}

export async function standalone(article:HTMLElement,view:DocumentView,name:string) {
  const clone=article.cloneNode(true) as HTMLElement
  const nodes=article.querySelectorAll('*')
  const copies=clone.querySelectorAll('*')
  const slugs=new Map<Element,string>()
  for(const [slug,node] of view.anchors) if(!slugs.has(node)) slugs.set(node,slug)
  if(slugs.size) nodes.forEach((node,i)=>{
    const slug=slugs.get(node)
    if(slug && !copies[i].id) copies[i].id=slug
  })
  clone.querySelectorAll('[data-change]').forEach(n=>n.removeAttribute('data-change'))
  clone.querySelectorAll('[data-reading]').forEach(n=>n.removeAttribute('data-reading'))
  // A standalone document starts at its own width and scroll position.
  clone.querySelectorAll<HTMLElement>('.table-scroll.pin-label').forEach(wrap=>{
    wrap.classList.remove('pin-label')
    wrap.style.removeProperty('--label-width')
    wrap.style.removeProperty('--table-height')
    wrap.querySelector('table')?.style.removeProperty('--visible-columns')
  })
  clone.querySelectorAll('button,.code-head').forEach(b=>b.remove())
  clone.querySelectorAll('details').forEach(d=>d.open=true)
  clone.querySelectorAll('.folded,.closed,.contrast,.numbered').forEach(n=>n.classList.remove('folded','closed','contrast','numbered'))
  for(const a of clone.querySelectorAll('a')) {
    if(!/^(#|https?:|mailto:)/i.test(a.getAttribute('href')||'')) a.removeAttribute('href')
    a.rel='noreferrer'
  }
  for(const img of clone.querySelectorAll('img')) {
    if(img.src.startsWith('blob:')) {
      const data=await (await fetch(img.src)).blob()
      const reader=new FileReader()
      img.src=await new Promise<string>((resolve,reject)=>{
        reader.onload=()=>resolve(String(reader.result));reader.onerror=reject;reader.readAsDataURL(data)
      })
    } else if(!img.src.startsWith('data:')) img.replaceWith(el('span',img.alt||'网络图片'))
  }
  const html=el('html')
  html.lang='zh-CN'
  for(const attr of ['data-theme','data-font','style']) html.setAttribute(attr,document.documentElement.getAttribute(attr) || '')
  const head=el('head')
  head.innerHTML='<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; font-src data:; style-src \'unsafe-inline\'; base-uri \'none\'">'
  const css=[...document.styleSheets].flatMap(sheet=>[...sheet.cssRules]).map(rule=>rule.cssText).join('\n')
  head.append(el('title',name),el('style',css+'\nbody{overflow:visible;user-select:text}article pre code{white-space:pre-wrap;overflow-wrap:anywhere}article table{table-layout:fixed;overflow-wrap:anywhere}article th{white-space:normal}article img{cursor:auto}article{padding-bottom:60px}'))
  const body=el('body')
  body.append(clone)
  html.append(head,body)
  return '<!doctype html>'+html.outerHTML
}
