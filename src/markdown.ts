import MarkdownIt from 'markdown-it'
import { katex } from '@mdit/plugin-katex'
import { tasklist } from '@mdit/plugin-tasklist'
import { alert } from '@mdit/plugin-alert'
import footnote from 'markdown-it-footnote'
import hljs from 'highlight.js/lib/common'
import swift from 'highlight.js/lib/languages/swift'
import kotlin from 'highlight.js/lib/languages/kotlin'
import dart from 'highlight.js/lib/languages/dart'
import lua from 'highlight.js/lib/languages/lua'

for (const [name,language] of Object.entries({swift,kotlin,dart,lua})) hljs.registerLanguage(name,language)

const md = new MarkdownIt({
  html:true, linkify:true, breaks:true,
  highlight(code, lang) {
    if (lang && code.length <= 80000 && hljs.getLanguage(lang))
      return hljs.highlight(code,{language:lang,ignoreIllegals:true}).value
    return ''
  }
}).use(tasklist,{label:false}).use(alert).use(footnote).use(katex,{
  trust:false, maxSize:50, maxExpand:1000, mathFence:true, logger:() => 'ignore' as const
})

// The resulting HTML must pass the renderer allowlist before insertion into the document.
export function parseMarkdown(source:string,editLines?:number[]) {
  const frontmatter = source.match(/^---[ \t]*\r?\n([\s\S]{1,32000}?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/)
  const info = frontmatter && /^\S+\s*:/m.test(frontmatter[1]) ? frontmatter : null
  const header=info ? '<details><summary>文档属性</summary><pre>'+md.utils.escapeHtml(info[1])+'</pre></details>' : ''
  const body=info?source.slice(info[0].length):source
  if(!editLines) return header+md.render(body)
  // Only the editor needs this map. Keep positions outside the HTML so a
  // document cannot supply attributes that control editor selections.
  const env={}
  const tokens=md.parse(body,env)
  const first=info?info[0].split('\n').length:1
  if(info) editLines.push(1)
  for(const token of tokens)
    if(token.level===0 && token.map && token.nesting!==-1) editLines.push(token.map[0]+first)
  return header+md.renderer.render(tokens,md.options,env)
}

// Assign the Unicode category once per code point, without keeping any
// words or text. Allocate one small table per Unicode plane actually used.
const classes:Uint8Array[]=[]
const individual=/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u
const alphanumeric=/[\p{L}\p{N}]/u
const single=1,word=2,separator=3
function wordClass(code:number) {
  const plane=classes[code>>>16]??=new Uint8Array(65536)
  const offset=code&65535
  if(plane[offset]) return plane[offset]
  const char=String.fromCodePoint(code)
  return plane[offset]=individual.test(char)?single:alphanumeric.test(char)?word:separator
}

export function wordCount(text:string) {
  let count=0,previous=separator
  for(let i=0;i<text.length;i++) {
    const code=text.codePointAt(i)!
    const type=wordClass(code)
    if(type===single || (type===word && previous!==word)) count++
    previous=type
    if(code>0xffff) i++
  }
  return count
}
