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
  html:true, linkify:true,
  highlight(code, lang) {
    if (lang && code.length <= 80000 && hljs.getLanguage(lang))
      return hljs.highlight(code,{language:lang,ignoreIllegals:true}).value
    return ''
  }
}).use(tasklist,{label:false}).use(alert).use(footnote).use(katex,{
  trust:false, maxSize:50, maxExpand:1000, mathFence:true, logger:() => 'ignore' as const
})

// The resulting HTML must pass the renderer allowlist before insertion into the document.
export function parseMarkdown(source:string) {
  const frontmatter = source.match(/^---[ \t]*\r?\n([\s\S]{1,32000}?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/)
  const info = frontmatter && /^\S+\s*:/m.test(frontmatter[1]) ? frontmatter : null
  return (info ? '<details><summary>文档属性</summary><pre>'+md.utils.escapeHtml(info[1])+'</pre></details>' : '') +
    md.render(info ? source.slice(info[0].length) : source)
}

export function wordCount(text:string) {
  return text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[[\p{L}\p{N}]&&[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]]+/gv)?.length ?? 0
}
