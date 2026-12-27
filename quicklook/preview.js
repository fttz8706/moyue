import {documentLanguage,frontMatter,prose} from '../shared/prose'
import MarkdownIt from 'markdown-it'
const md=new MarkdownIt({html:false,linkify:false,breaks:true})
md.renderer.rules.image=(tokens,i)=>md.utils.escapeHtml(tokens[i].content || globalThis.imageLabel || 'Image')
md.renderer.rules.link_open=()=>'<span class="link">'
md.renderer.rules.link_close=()=>'</span>'
const header=frontMatter(markdownText)
const env={}
const tokens=md.parse(header?markdownText.slice(header[0].length):markdownText,env)
const lang=documentLanguage(prose(tokens))
globalThis.result=`<!doctype html><html lang="${lang}"><head><meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
:root{color-scheme:light dark;--text:#28312e;--subtle:#f3f7f5;--green:#20755e;--line:#e1eae6}
@media(prefers-color-scheme:dark){:root{--text:#e1e9e6;--subtle:#272f2c;--green:#90d7b9;--line:#34433d}}
body{margin:auto;max-width:760px;padding:30px 7% 60px;color:var(--text);font:16px/1.85 -apple-system,"PingFang SC",sans-serif;overflow-wrap:anywhere}
html[lang=en] body{max-width:66ch;line-height:1.6}
h1,h2,h3,h4{line-height:1.42;margin:1.5em 0 .5em}body>:first-child{margin-top:0}
pre,code{font:14px/1.65 Menlo,monospace;background:var(--subtle);border-radius:5px;padding:3px}
pre{padding:14px;white-space:pre-wrap}blockquote{margin:18px 0;padding:1px 18px;border-left:3px solid var(--green);background:var(--subtle)}
table{border-spacing:0;width:100%}th,td{padding:8px 12px;text-align:left;border-bottom:1px solid var(--line)}
th{background:var(--subtle)}hr{border:0;border-top:1px solid var(--line)}.link{color:var(--green)}
</style></head><body>${md.renderer.render(tokens,md.options,env)}</body></html>`
