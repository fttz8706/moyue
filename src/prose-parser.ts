import MarkdownIt,{type MarkdownItOptions} from 'markdown-it'
import {katex} from '@mdit/plugin-katex'
import {tasklist} from '@mdit/plugin-tasklist'
import {alert} from '@mdit/plugin-alert'
import footnote from 'markdown-it-footnote'
import {frontMatter,prose} from '../shared/prose'
import {statistics,type Statistics} from '../shared/statistics'

// A single syntax configuration for reading, source, preview and word counts.
// Parsing for statistics never renders HTML, highlights code or loads a resource.
export function makeParser(highlight?:MarkdownItOptions['highlight']) {
  return new MarkdownIt({html:true,linkify:true,breaks:true,highlight}).use(tasklist,{label:false})
    .use(alert).use(footnote).use(katex,{
      trust:false,maxSize:50,maxExpand:1000,mathFence:true,logger:()=>'ignore' as const
    })
}
let parser:ReturnType<typeof makeParser>|undefined
export function markdownStatistics(source:string):Statistics {
  const info=frontMatter(source)
  const text=info?source.slice(info[0].length):source
  const md=parser??=makeParser()
  return statistics(prose(md.parse(text,{})))
}

// Avoid a token tree the size of an entire book in the editor worker. A fence
// can span arbitrarily many chunks. Conservatively exclude its whole contents.
export function longStatistics(source:string) {
  if(source.length<=240000) return markdownStatistics(source)
  const total=statistics('')
  const front=frontMatter(source)
  let fence='',start=front?.[0].length||0,chunk='',sample=''
  const flush=()=>{
    if(!chunk) return
    const md=parser??=makeParser()
    const value=prose(md.parse(chunk,{}))
    const part=statistics(value)
    total.words+=part.words
    total.cjk+=part.cjk
    total.characters+=part.characters+(total.characters && part.characters?1:0)
    if(sample.length<16384) sample+=value.slice(0,16384)+'\n'
    chunk=''
  }
  while(start<source.length) {
    const end=source.indexOf('\n',start)
    const line=source.slice(start,end===-1?source.length:end).replace(/\r$/,'')
    start=end===-1?source.length:end+1
    if(fence) {
      const trim=line.trim()
      if(trim.startsWith(fence) && (fence==='$$'?trim===fence:
        !trim.replace(fence[0]==='~'?/^~+/:/^\x60+/,''))) fence=''
      continue
    }
    const marker=/^ {0,3}(\x60{3,}|~{3,}|\$\$\s*$)/.exec(line)?.[1]
    // A backtick inside the info string invalidates the opener. For
    // example, a line containing an inline code span must not hide the
    // remainder of a long article.
    if(marker && !(marker[0]==='\x60' && line.trimStart().slice(marker.length).includes('\x60'))) {
      fence=marker.trim()
      chunk+='\n'
      continue
    }
    if(chunk.length>64000 && (!line.trim() || chunk.length>120000)) flush()
    // A multi-megabyte uninterrupted paragraph is typically generated data.
    // Avoid parsing it as a single enormous table, link, or fence.
    if(line.length>240000) {
      flush()
      const part=statistics(line)
      total.words+=part.words
      total.cjk+=part.cjk
      total.characters+=part.characters+(total.characters && part.characters?1:0)
      if(sample.length<16384) sample+=line.slice(0,16384)
    } else chunk+=line+'\n'
  }
  flush()
  total.language=statistics(sample).language
  return total
}
