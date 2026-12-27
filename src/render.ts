import {t} from '../shared/i18n'
import DOMPurify from 'dompurify'
import Slugger from 'github-slugger'
import {parseMarkdown} from './markdown'
import {statistics,type Statistics} from '../shared/statistics'
import {longStatistics} from './prose-parser'
import { icon, type Icon } from './icons'
import type { DocumentData } from '../native/shared'

export type Heading = {element: HTMLElement, title: string, level:number}
export type DocumentView = {
  headings: Heading[], anchors: Map<string,HTMLElement>, stats:Statistics,
  hasMedia:boolean, loaded: Promise<unknown>, dispose: () => void
}

const allowedTags = ('p br hr a img strong b i em u s del ins strike small big mark sub sup kbd samp abbr time wbr '+
  'details summary table thead tbody tfoot tr td th caption col colgroup dl dd dt ul ol li blockquote '+
  'h1 h2 h3 h4 h5 h6 input pre code span div section figure figcaption '+
  'math semantics annotation mrow mi mn mo mtext mfrac mtable mspace mtr mtd msqrt mroot mover munder '+
  'msub msup msubsup munderover mpadded mstyle menclose mphantom mmultiscripts svg path line').split(' ')
const allowedAttrs = ('href name id src alt title align colspan rowspan start reversed type width height open checked '+
  'disabled class style aria-hidden encoding mathvariant display viewBox preserveAspectRatio d x1 y1 x2 y2 '+
  'stroke stroke-width fill xmlns stretchy accent columnalign scriptlevel displaystyle').split(' ')

export function sanitized(markdown:string,editLines?:number[],onCount?:(stats:Statistics)=>void) {
  const html=parseMarkdown(markdown,editLines,onCount)
  let input:string|DocumentFragment=html
  // For raw HTML and media, parse in an inert template before handing nodes
  // to the sanitizer. Prose can go directly through the same DOMPurify policy,
  // avoiding a second copy of the tree. Neither path attaches untrusted HTML.
  if(markdown.includes('<') || /<(?:img|svg)\b/i.test(html)) {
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
async function setImage(img:HTMLImageElement, src:string, path:string, urls:string[], live:()=>boolean,guide:boolean) {
  const error = () => {
    const text = document.createElement('span')
    text.className = 'img-error'
    text.append(icon('ImageOff',15),img.alt || t('图片无法加载'))
    text.title = src.startsWith('data:') ? t('图片无法加载') : src
    img.replaceWith(text)
  }
  img.onerror = error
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
    button.append(icon('CloudDownload',16), t('加载网络图片') + (img.alt ? ' · '+img.alt : ''))
    button.title = src
    button.onclick = () => { button.replaceWith(img); img.src = src }
    img.replaceWith(button)
    return
  } else {
    const bytes = await window.reader.image(path,src)
    if (!live()) return
    if (!bytes) return error()
    const ext = decodeURIComponent(src.split(/[?#]/)[0]).split('.').pop()!.toLowerCase()
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)],{type:'image/'+(types[ext] || ext)}))
    urls.push(url)
    img.src = url
  }
  await img.decode().catch(() => {})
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
    img.alt = t('Mermaid 图表')
    const url = URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))
    urls.push(url)
    img.src = url
    await img.decode()
    if (live()) pre.replaceWith(img)
  } catch { /* Leave the original highlighted source when the diagram is invalid. */ }
}

export function renderDocument(article:HTMLElement, file:DocumentData, source:boolean, toast:(s:string)=>void,editLines?:number[]):DocumentView {
  const headings:Heading[] = []
  const anchors = new Map<string,HTMLElement>()
  const slugger = new Slugger()
  const urls:string[] = []
  const tasks:Promise<unknown>[] = []
  let alive = true
  const live = () => alive
  const raw = source || /\.txt$/i.test(file.name)
  const guide=!file.path && !source && !editLines
  const fragment = document.createDocumentFragment()
  let stats=statistics('')
  if (!file.text.trim()) {
    const p = document.createElement('p')
    p.textContent = editLines?t('预览会显示在这里'):t('这份文档是空的')
    p.className = 'empty-doc'
    fragment.append(p)
  } else if (raw) {
    const pre = document.createElement('pre')
    pre.className = 'raw'
    pre.textContent = file.text
    fragment.append(pre)
    try {stats=source && !/\.txt$/i.test(file.name)?longStatistics(file.text):statistics(file.text)}
    catch {stats=statistics(file.text)}
  } else {
    fragment.append(sanitized(file.text,editLines,value=>{stats=value}))
    if(file.text.startsWith('---') && fragment.firstElementChild?.matches('details'))
      fragment.firstElementChild.classList.add('doc-property')
    for (const el of fragment.querySelectorAll<HTMLElement>('[id],[name]')) {
      anchors.set(el.id || el.getAttribute('name') || '',el)
      el.removeAttribute('id')
      el.removeAttribute('name')
    }
    for (const el of fragment.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) {
      const title = el.textContent?.trim() || el.querySelector('img')?.alt || t('无标题')
      headings.push({element:el,title,level:Number(el.tagName[1])})
      anchors.set(slugger.slug(title),el)
    }
    for (const img of fragment.querySelectorAll('img')) {
      const src = img.getAttribute('src') || ''
      img.removeAttribute('src')
      tasks.push(setImage(img,src,file.path,urls,live,guide))
    }
    for (const table of fragment.querySelectorAll('table')) {
      const wrap = document.createElement('div')
      wrap.className = 'table-scroll'
      table.replaceWith(wrap)
      wrap.append(table)
    }
    const labels:Record<string,[string,Icon]> = {
      TIP:[t('提示'),'Lightbulb'],NOTE:[t('注意'),'Info'],IMPORTANT:[t('重要'),'CircleAlert'],
      WARNING:[t('警告'),'TriangleAlert'],CAUTION:[t('小心'),'CircleAlert']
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
      button.title = t('复制代码')
      button.setAttribute('aria-label',t('复制代码'))
      button.append(icon('Copy',15))
      button.onclick = () => {
        window.reader.write(code.textContent || '')
        button.classList.add('done')
        button.replaceChildren(icon('Check',15))
        toast(t('代码已复制'))
        setTimeout(() => {button.classList.remove('done'); button.replaceChildren(icon('Copy',15))},1400)
      }
      head.append(lang,button)
      pre.prepend(head)
      if (lang.toLowerCase() === 'mermaid') tasks.push(diagram(pre,code.textContent || '',urls,live))
    }
  }
  if(raw) article.dataset.source=/\.txt$/i.test(file.name)?'text':'markdown'
  else delete article.dataset.source
  article.lang=stats.language
  article.dataset.language=stats.language
  article.replaceChildren(fragment)
  article.classList.toggle('guide',guide)
  return {headings,anchors,stats,hasMedia:!!tasks.length,loaded:Promise.allSettled(tasks),dispose:() => {
    alive = false
    urls.forEach(url => URL.revokeObjectURL(url))
  }}
}
