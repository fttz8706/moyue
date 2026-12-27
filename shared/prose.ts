import type {Token} from 'markdown-it'

export type DocumentLanguage='en'|'zh-CN'|'und'
export function frontMatter(source:string) {
  const front=source.match(/^---[ \t]*\r?\n([\s\S]{1,32000}?)\r?\n(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/)
  return front && /^\S+\s*:/m.test(front[1]) ? front : null
}

// Read the Markdown parser's inline text instead of rendered textContent.
// Keep adjoining style runs together, but always separate rows and cells.
// This module is also bundled for the Quick Look extension (Safari 15).
export function prose(tokens:Token[]) {
  let text=''
  for(const token of tokens) {
    if(token.type==='inline') {
      const inline=token.children || []
      let skipLink=false,skipTag=''
      for(const item of inline) {
        if(item.type==='html_inline') {
          const tag=/^<(\/?)(code|pre|script|style)\b/i.exec(item.content)
          if(tag) {
            if(tag[1] && skipTag===tag[2].toLowerCase()) skipTag=''
            else if(!tag[1] && !skipTag) {skipTag=tag[2].toLowerCase();text+=' '}
          } else if(/^<br\b/i.test(item.content)) text+=' '
          continue
        }
        if(skipTag) continue
        switch(item.type) {
          case 'link_open':skipLink=item.markup==='autolink' || item.markup==='linkify';break
          case 'link_close':skipLink=false;break
          case 'text':case 'text_special':
            if(!skipLink) text+=item.content
            break
          case 'softbreak':case 'hardbreak':case 'code_inline':case 'math_inline':case 'image':
            text+=' '
            break
        }
      }
      text+='\n'
    } else if(token.type==='html_block') {
      text+=token.content.replace(/<!--[\s\S]*?-->|<(script|style|pre|code)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ')
        .replace(/<[^<>]*>/g,' ')+'\n'
    }
  }
  return text.trim()
}

export function documentLanguage(prose:string):DocumentLanguage {
  // Use a bounded sample and avoid assigning a language to numbers, a snippet
  // of code, or a genuinely bilingual page. This never rewrites the document.
  const sample=prose.slice(0,16384)
  if(/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(sample)) return 'und'
  const latin=sample.match(/\p{Script=Latin}/gu)?.length || 0
  const han=sample.match(/\p{Script=Han}/gu)?.length || 0
  if(latin>=4 && latin>han*6) return 'en'
  if(han>=2 && han*2>=latin) return 'zh-CN'
  return 'und'
}
