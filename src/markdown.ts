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

export function wordCount(text:string) {
  // Count runs instead of allocating one match entry per CJK character.
  const words=/([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+)|[[\p{L}\p{N}]&&[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]]+/gv
  let count=0,hit:RegExpExecArray|null
  while((hit=words.exec(text))) {
    const cjk=hit[1]
    if(!cjk) {count++;continue}
    // Supplementary-plane ideographs occupy two UTF-16 code units but count once.
    for(let i=0;i<cjk.length;i++) if((cjk.charCodeAt(i)&0xfc00)!==0xdc00) count++
  }
  return count
}
