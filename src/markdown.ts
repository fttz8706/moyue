import {t} from '../shared/i18n'
import {frontMatter,prose} from '../shared/prose'
import {statistics,type Statistics} from '../shared/statistics'
import {makeParser} from './prose-parser'
export {wordCount} from '../shared/statistics'
import hljs from 'highlight.js/lib/common'
import swift from 'highlight.js/lib/languages/swift'
import kotlin from 'highlight.js/lib/languages/kotlin'
import dart from 'highlight.js/lib/languages/dart'
import lua from 'highlight.js/lib/languages/lua'

for (const [name,language] of Object.entries({swift,kotlin,dart,lua})) hljs.registerLanguage(name,language)

const md=makeParser((code,lang)=>{
  if(lang && code.length<=80000 && hljs.getLanguage(lang))
    return hljs.highlight(code,{language:lang,ignoreIllegals:true}).value
  return ''
})

// The resulting HTML must pass the renderer allowlist before insertion into the document.
export function parseMarkdown(source:string,editLines?:number[],onCount?:(stats:Statistics)=>void) {
  const info=frontMatter(source)
  const header=info?'<details><summary>'+t('文档属性')+'</summary><pre>'+md.utils.escapeHtml(info[1])+'</pre></details>':''
  const body=info?source.slice(info[0].length):source
  const env={}
  const tokens=md.parse(body,env)
  if(onCount) onCount(statistics(prose(tokens)))
  if(editLines) {
    // Keep positions outside the HTML so a document cannot supply attributes
    // that control editor selections.
    const first=info?info[0].split('\n').length:1
    if(info) editLines.push(1)
    for(const token of tokens)
      if(token.level===0 && token.map && token.nesting!==-1) editLines.push(token.map[0]+first)
  }
  return header+md.renderer.render(tokens,md.options,env)
}
