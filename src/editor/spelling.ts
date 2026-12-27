import {syntaxTree,syntaxTreeAvailable} from '@codemirror/language'
import {Compartment, type EditorState} from '@codemirror/state'
import {Decoration,EditorView,ViewPlugin,type ViewUpdate} from '@codemirror/view'
import {frontMatter} from '../../shared/prose'

type Span={from:number,to:number}
const protectedNodes=new Set([
  'FencedCode','CodeBlock','InlineCode','URL','LinkReference','LinkTitle','LinkLabel',
  'HTMLBlock','HTMLTag','CommentBlock','Comment','Autolink','ProcessingInstruction','Entity'
])
// Explicit links, bare URLs, email, local paths and identifiers often contain
// natural-looking words. Keep a complete token out of the system checker.
const technical=/(?:[\\/]|@|__|[\p{L}\d]_[\p{L}\d]|(?:^|[^\p{L}])www\.|\.[a-z]{1,8}(?:[?#!,.:)"'\]]|$))/iu

// CodeMirror parses Markdown incrementally. Fail closed for the part that has
// not yet been parsed, and limit additional scans to visible text.
export function spellingExclusions(state:EditorState,ranges:readonly Span[]) {
  const spans:Span[]=[]
  const tree=syntaxTree(state)
  const doc=state.doc
  let metadata=0
  if(ranges[0]?.from<32020 && doc.sliceString(0,3)==='---')
    metadata=frontMatter(doc.sliceString(0,32030))?.[0].length||0
  for(const {from,to} of ranges) {
    if(from>=to) continue
    if(!syntaxTreeAvailable(state,to)) {spans.push({from,to});continue}
    if(from<metadata) spans.push({from,to:Math.min(to,metadata)})
    tree.iterate({from,to,enter(node){
      if(!protectedNodes.has(node.name)) return
      const left=Math.max(from,node.from),right=Math.min(to,node.to)
      if(left<right) spans.push({from:left,to:right})
      return false
    }})
    const text=doc.sliceString(from,to)
    for(const match of text.matchAll(/<code\b[^>]*>[\s\S]*?(?:<\/code>|$)|\$\$[\s\S]*?(?:\$\$|$)|\$[^\n$]+\$|[^\s\[\]()<>]+/gi)) {
      const token=match[0]
      if(token.startsWith('$') || /^<code\b/i.test(token) || technical.test(token) || token.includes('`')) {
        const start=from+match.index
        spans.push({from:start,to:start+token.length})
      }
    }
  }
  spans.sort((a,b)=>a.from-b.from || a.to-b.to)
  const merged:Span[]=[]
  for(const span of spans) {
    const prev=merged.at(-1)
    if(prev && prev.to>=span.from) prev.to=Math.max(prev.to,span.to)
    else merged.push(span)
  }
  return merged
}

const skip=Decoration.mark({attributes:{spellcheck:'false'}})
function marks(view:EditorView) {
  return Decoration.set(spellingExclusions(view.state,view.visibleRanges).map(s=>skip.range(s.from,s.to)))
}
const guard=ViewPlugin.fromClass(class {
  decorations
  constructor(view:EditorView) {this.decorations=marks(view)}
  update({view,startState,state,docChanged,viewportChanged}:ViewUpdate) {
    if(docChanged || viewportChanged || syntaxTree(state)!==syntaxTree(startState)) this.decorations=marks(view)
  }
},{decorations:plugin=>plugin.decorations})

export function editorSpelling(supported:boolean) {
  const compartment=new Compartment()
  const configure=(enabled:boolean)=>{
    const on=supported && enabled
    return [EditorView.contentAttributes.of({spellcheck:String(on)}),on?guard:[]]
  }
  return {
    extension:(enabled:boolean)=>compartment.of(configure(enabled)),
    set:(view:EditorView,enabled:boolean)=>view.dispatch({effects:compartment.reconfigure(configure(enabled))})
  }
}
