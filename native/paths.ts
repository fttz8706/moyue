// Match complete path components, including nested roots, without changing
// similarly named siblings. Both the renderer and main process use POSIX paths.
export function relocated(from:string,to:string) {
  return (path:string)=>path===from || path.startsWith(from+'/') ? to+path.slice(from.length) : path
}
