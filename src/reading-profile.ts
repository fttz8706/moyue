// Diagnostic builds only. The normal bundle drops both the marks and the
// extra layout read used to separate layout from reading-position recovery.
export const readingStep=import.meta.env.VITE_READING_PROFILE==='1'
  ? (name:string)=>performance.mark('reading:'+name)
  : undefined
