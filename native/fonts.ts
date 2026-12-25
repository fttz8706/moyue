import {execFile} from 'node:child_process'
import {promisify} from 'node:util'

const run = promisify(execFile)

// Ask AppKit for family names only. The script is constant and never receives document data.
const families = `ObjC.import('AppKit')
JSON.stringify(ObjC.deepUnwrap($.NSFontManager.sharedFontManager.availableFontFamilies))`

export async function installedFonts():Promise<string[]> {
  const options = {timeout:4000, maxBuffer:1024*1024, encoding:'utf8' as const}
  try {
    const names:unknown = process.platform==='darwin'
      ? JSON.parse((await run('/usr/bin/osascript',['-l','JavaScript','-e',families],options)).stdout)
      : (await run('fc-list',['--format=%{family[0]}\\n'],options)).stdout.split('\n')
    if(!Array.isArray(names)) return []
    return [...new Set(names.filter((n):n is string => typeof n==='string' && !!n && !n.startsWith('.')))]
  } catch {
    return []
  }
}
