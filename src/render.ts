import DOMPurify from 'dompurify'
import {documentBlocks,type Blocks} from './document-blocks'
import {readingStep} from './reading-profile'
import type {ImageSizes,ReadingPlan} from './reading-cache'
import Slugger from 'github-slugger'
import { parseMarkdown, readingParts, wordCount } from './markdown'
import { icon, type Icon } from './icons'
import type { DocumentData } from '../native/shared'

export type Heading = {element: HTMLElement, title: string, level:number, slug:string}
export type DocumentView = {
  headings: Heading[], anchors: Map<string,HTMLElement>, words:number,
  blocks?:Blocks, hasMedia:boolean, loaded: Promise<unknown>, dispose: () => void,
  photos?:{
    images:HTMLImageElement[],dimensions:()=>ImageSizes|undefined,
    reload:()=>Promise<unknown>|undefined
  }
}

const allowedTags = ('p br hr a img strong b i em u s del ins strike small big mark sub sup kbd samp abbr time wbr '+
  'details summary table thead tbody tfoot tr td th caption col colgroup dl dd dt ul ol li blockquote '+
  'h1 h2 h3 h4 h5 h6 input pre code span div section figure figcaption '+
  'math semantics annotation mrow mi mn mo mtext mfrac mtable mspace mtr mtd msqrt mroot mover munder '+
  'msub msup msubsup munderover mpadded mstyle menclose mphantom mmultiscripts svg path line').split(' ')
const allowedAttrs = ('href name id src alt title align colspan rowspan start reversed type width height open checked '+
  'disabled class style aria-hidden encoding mathvariant display viewBox preserveAspectRatio d x1 y1 x2 y2 '+
  'stroke stroke-width fill xmlns stretchy accent columnalign scriptlevel displaystyle').split(' ')

function sanitized(markdown:string,parts:ReadingPlan['parts']) {
  if(typeof parts==='string') return cleanHTML(parts,markdown.includes('<'))
  // These runs are complete top-level Markdown blocks. Group them in one
  // inert sanitizer pass, then unwrap the sections in their original slots.
  // A source containing raw HTML never takes this path.
  const runs=parts.filter(part=>typeof part==='string')
  let grouped:DocumentFragment|undefined
  if(runs.length>1) {
    grouped=cleanHTML('<section>'+runs.join('</section><section>')+'</section>',false)
    if(grouped.childNodes.length!==runs.length ||
       Array.from(grouped.childNodes).some(node=>node.nodeName!=='SECTION'))
      return cleanHTML(parseMarkdown(markdown),false)
  }
  // The template's owner document is inert, even for sanitized images whose
  // sources have not yet been replaced by local blobs or consent buttons.
  const fragment=document.createElement('template').content
  for(const part of parts) {
    if(typeof part==='string') {
      if(!grouped) fragment.append(cleanHTML(part,false))
      else {
        const section=grouped.firstChild!
        while(section.firstChild) fragment.append(section.firstChild)
        section.remove()
      }
    } else {
      const block=fragment.ownerDocument.createElement(part.tag)
      block.textContent=part.text
      fragment.append(block,'\n')
    }
  }
  return fragment
}

function cleanHTML(html:string,raw:boolean) {
  let input:string|DocumentFragment=html
  // For raw HTML and media, parse in an inert template before handing nodes
  // to the sanitizer. Prose can go directly through the same DOMPurify policy,
  // avoiding a second copy of the tree. Neither path attaches untrusted HTML.
  if(raw || /<(?:img|svg)\b/i.test(html)) {
    const template=document.createElement('template')
    template.innerHTML=html
    input=template.content
  }
  const fragment = DOMPurify.sanitize(input,{
    ALLOWED_TAGS:allowedTags, ALLOWED_ATTR:allowedAttrs, ALLOW_DATA_ATTR:false,
    ALLOW_ARIA_ATTR:false, RETURN_DOM_FRAGMENT:true
  })!
  for (const el of fragment.querySelectorAll<HTMLElement>('[style]')) {
    const style = el.getAttribute('style') || ''
    el.removeAttribute('style')
    for (const rule of style.split(';')) {
      const [key,value] = rule.split(':').map(s => s.trim())
      if (!value) continue
      if (key === 'text-align' && /^(left|center|right)$/.test(value) ||
        el.closest('.katex') && /^(height|width|min-width|top|left|vertical-align|margin-(left|right)|padding-left|border-bottom-width|font-size|bottom|color|position)$/.test(key)
        && /^(?:-?[\d.]+(?:em|px|%)?|relative|#[0-9a-f]{3,8}|[a-z]+)$/i.test(value) && value !== 'fixed')
        el.style.setProperty(key,value)
    }
  }
  for (const el of fragment.querySelectorAll('[class]')) {
    const classes = [...el.classList].filter(c => el.closest('.katex') ||
      /^(?:katex[-\w]*|language-\S+|hljs[-\w]*|task-list-[-\w]+|markdown-alert[-\w]*|footnote[-\w]*)$/.test(c))
    el.setAttribute('class',classes.join(' '))
  }
  for (const input of fragment.querySelectorAll('input')) {
    if (input.type !== 'checkbox') input.remove()
    else input.disabled = true
  }
  // Inline SVG is used only for KaTeX's stretchy operators.
  for (const svg of fragment.querySelectorAll('svg')) if (!svg.closest('.katex')) svg.remove()
  return fragment
}

const types:Record<string,string> = {svg:'svg+xml',jpg:'jpeg',ico:'x-icon'}
// Only reserve intrinsic sizes for local raster images. Never override
// authored dimensions, size an SVG, or carry over network consent.
function localPhoto(img:HTMLImageElement,src:string) {
  return src.length<=512 && !/^(?:[\/\\]|[\w+-]+:)/.test(src) &&
    /\.(?:png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(src.split(/[?#]/,1)[0]) &&
    !img.hasAttribute('width') && !img.hasAttribute('height') && !img.hasAttribute('style')
}

async function setImage(img:HTMLImageElement, src:string, path:string, urls:string[], live:()=>boolean,guide:boolean,
  sizes?:ImageSizes,previous?:ImageSizes) {
  const error = () => {
    if(!live()) return
    sizes?.delete(src)
    const text = document.createElement('span')
    text.className = 'img-error'
    text.append(icon('ImageOff',15),img.alt || '图片无法加载')
    text.title = src.startsWith('data:') ? '图片无法加载' : src
    img.replaceWith(text)
  }
  img.onerror = error
  const hint=sizes && (sizes.get(src)??previous?.get(src))
  if (guide && src === 'mountains.webp') {
    img.className = 'panorama'
    // Keep the guide illustration out of the startup bundle. Retain a data
    // URL so the standalone export still embeds it without a file dependency.
    const {default:landscape}=await import('./mountains.webp?inline')
    if (!live()) return
    img.src = landscape
  } else if (/^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(src)) {
    img.src = src
  } else if (/^https:\/\//i.test(src)) {
    const button = document.createElement('button')
    button.className = 'load-image'
    button.append(icon('CloudDownload',16), '加载网络图片' + (img.alt ? ' · '+img.alt : ''))
    button.title = src
    button.onclick = () => { button.replaceWith(img); img.src = src }
    img.replaceWith(button)
    return
  } else {
    // Constrain the previous size to the current column during the disk read.
    if(hint) img.setAttribute('style','display:inline-block;visibility:hidden;contain:size;width:'+hint.width+'px;aspect-ratio:'+hint.width+'/'+hint.height)
    const bytes = await window.reader.image(path,src).catch(()=>null)
    if (!live()) return
    if (!bytes) return error()
    const ext = decodeURIComponent(src.split(/[?#]/)[0]).split('.').pop()!.toLowerCase()
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'image/'+(types[ext] || ext)}))
    urls.push(url)
    img.src = url
  }
  await img.decode().catch(() => {})
  if(sizes && live()) {
    if(hint) img.removeAttribute('style')
    const {naturalWidth:width,naturalHeight:height}=img
    if(width && height && width<=16384 && height<=16384 && (sizes.has(src) || sizes.size<64))
      sizes.set(src,{width,height})
    else sizes.delete(src)
  }
}

async function diagram(pre:HTMLElement, code:string, urls:string[], live:()=>boolean) {
  if (code.length > 50000) return
  try {
    const {default:mermaid} = await import('mermaid')
    if (!live()) return
    mermaid.initialize({startOnLoad:false,securityLevel:'strict',theme:'neutral'})
    const {svg} = await mermaid.render('chart'+crypto.randomUUID().replaceAll('-',''),code)
    if (!live()) return
    // Display the chart as an image so scripts, embedded links and remote resources stay inert.
    const img = new Image()
    img.className = 'chart'
    img.alt = 'Mermaid 图表'
    const url = URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
    urls.push(url)
    img.src = url
    await img.decode()
    if (live()) pre.replaceWith(img)
  } catch { /* Leave the original highlighted source when the diagram is invalid. */ }
}

export function renderDocument(article:HTMLElement, file:DocumentData, source:boolean, toast:(s:string)=>void,
  editLines?:number[],read?:()=>ReadingPlan,previous?:ImageSizes):DocumentView {
  const headings:Heading[] = []
  const anchors = new Map<string,HTMLElement>()
  const slugger = new Slugger()
  const urls:string[] = []
  const tasks:Promise<unknown>[] = []
  const photos:{img:HTMLImageElement,src:string}[]=[]
  const path=file.path
  let alive = true
  const live = () => alive
  const raw = source || /\.txt$/i.test(file.name)
  const guide=!file.path && !source && !editLines
  const empty=!file.text.trim()
  // Keep the sanitized fragment inert until all media sources have been
  // resolved or removed. Avoid moving every block through a second fragment.
  let fragment:DocumentFragment,sizes:ImageSizes|undefined
  if(empty || raw) fragment=document.createDocumentFragment()
  else {
    readingStep?.('start')
    const plan=read?.()
    sizes=plan?.sizes
    const parts=plan?.parts??(editLines?parseMarkdown(file.text,editLines):readingParts(file.text))
    readingStep?.('markdown')
    fragment=sanitized(file.text,parts)
  }
  let words = 0,blocks:Blocks|undefined
  if (empty) {
    const p = document.createElement('p')
    p.textContent = editLines?'预览会显示在这里':'这份文档是空的'
    p.className = 'empty-doc'
    fragment.append(p)
    if(read && !raw) blocks=documentBlocks(fragment,file.text)
  } else if (raw) {
    const pre = document.createElement('pre')
    pre.className = 'raw'
    pre.textContent = file.text
    fragment.append(pre)
    words = wordCount(file.text)
  } else {
    readingStep?.('sanitize')
    if(read) blocks=documentBlocks(fragment,file.text)
    readingStep?.('blocks')
    for (const el of fragment.querySelectorAll<HTMLElement>('[id],[name]')) {
      anchors.set(el.id || el.getAttribute('name') || '',el)
      el.removeAttribute('id')
      el.removeAttribute('name')
    }
    for (const el of fragment.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) {
      const title = el.textContent?.trim() || el.querySelector('img')?.alt || '无标题'
      const slug=slugger.slug(title)
      headings.push({element:el,title,level:Number(el.tagName[1]),slug})
      anchors.set(slug,el)
    }
    words = wordCount(fragment.textContent ?? '')
    for (const img of fragment.querySelectorAll('img')) {
      const src = img.getAttribute('src') || ''
      img.removeAttribute('src')
      const hints=sizes && localPhoto(img,src)?sizes:undefined
      if(hints && photos.length<64) photos.push({img,src})
      tasks.push(setImage(img,src,path,urls,live,guide,hints,previous))
    }
    for (const table of fragment.querySelectorAll('table')) {
      const wrap = document.createElement('div')
      wrap.className = 'table-scroll'
      table.replaceWith(wrap)
      wrap.append(table)
    }
    const labels:Record<string,[string,Icon]> = {
      TIP:['提示','Lightbulb'],NOTE:['注意','Info'],IMPORTANT:['重要','CircleAlert'],
      WARNING:['警告','TriangleAlert'],CAUTION:['小心','CircleAlert']
    }
    for (const title of fragment.querySelectorAll('.markdown-alert-title')) {
      const text = title.textContent?.trim().toUpperCase() || ''
      if (Object.hasOwn(labels,text)) title.replaceChildren(icon(labels[text][1],17),labels[text][0])
    }
    for (const code of fragment.querySelectorAll<HTMLElement>('pre > code')) {
      const pre = code.parentElement!
      const lang = [...code.classList].find(c => c.startsWith('language-'))?.slice(9) || 'text'
      const head = document.createElement('div')
      head.className = 'code-head'
      const button = document.createElement('button')
      button.title = '复制代码'
      button.setAttribute('aria-label','复制代码')
      button.append(icon('Copy',15))
      button.onclick = async () => {
        if(!await window.reader.write(code.textContent || '')) return toast('复制失败，请重试')
        button.classList.add('done')
        button.replaceChildren(icon('Check',15))
        toast('代码已复制')
        setTimeout(() => {button.classList.remove('done'); button.replaceChildren(icon('Copy',15))},1400)
      }
      head.append(lang,button)
      pre.prepend(head)
      if (lang.toLowerCase() === 'mermaid') tasks.push(diagram(pre,code.textContent || '',urls,live))
    }
  }
  article.replaceChildren(fragment)
  article.classList.toggle('guide',guide)
  function release() {
    urls.forEach(url => URL.revokeObjectURL(url))
    urls.length=0
  }
  // Reopening the visible document can refresh just its photos. Require a
  // completed batch with every original image still in place. Missing files,
  // diagrams, pending reads and consent prompts all take the full draw path.
  let busy=true
  const ready=()=>{busy=false}
  function dimensions() {
    if(!alive || busy || photos.some(({img,src})=>!img.isConnected || !img.naturalWidth || !sizes?.has(src))) return
    return sizes
  }
  function reload() {
    if(!dimensions()) return
    busy=true
    release()
    return Promise.allSettled(photos.map(({img,src})=>{
      img.removeAttribute('src')
      return setImage(img,src,path,urls,live,false,sizes)
    })).then(ready)
  }
  return {headings,anchors,words,blocks,hasMedia:!!tasks.length,loaded:Promise.allSettled(tasks).then(ready),
    photos:photos.length && photos.length===tasks.length?{images:photos.map(p=>p.img),dimensions,reload}:undefined,
    dispose:()=>{alive=false;release()}}
}
