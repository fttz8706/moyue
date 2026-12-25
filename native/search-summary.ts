function clean(line:string) {
  return line.replace(/!?\[([^\]]*)\]\([^)]*\)/g,'$1').replace(/<[^>]*>|[*_`~#>]/g,'').trim()
}
export function summary(text:string) {
  const lines = text.slice(0,6000).replace(/^---\r?\n[\s\S]*?\n---\s*\n/,'').split(/\r?\n/)
  const heading = lines.find(line=>/^#{1,6}\s/.test(line))
  const paragraph=lines.find(line=>line.trim() && !/^\s*(?:!\[|#|\||[-*]|```)/.test(line))
  return {title:clean(heading || '').slice(0,100),
    snippet:paragraph ? clean(paragraph).slice(0,150) : lines.filter(line=>line!==heading && !/^\s*(?:!\[|#|```|---)/.test(line)).map(clean).filter(Boolean).join(' ').slice(0,150)}
}
