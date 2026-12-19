import hljs from 'highlight.js/lib/core'
import { languages } from '@shared/codeLanguages'

for (const [name, grammar] of Object.entries(languages)) hljs.registerLanguage(name, grammar)

export default function HighlightedCode({ code, language }: { code: string; language: string }) {
  if (!hljs.getLanguage(language)) return <>{code}</>
  const { value } = hljs.highlight(code, { language, ignoreIllegals: true })
  return <span dangerouslySetInnerHTML={{ __html: value }} />
}
