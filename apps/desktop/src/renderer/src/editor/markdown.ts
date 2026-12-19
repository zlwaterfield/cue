import { parsePreview, renderInline } from '@shared/markdownPreview'

export function preview(text: string) {
  const view = parsePreview(text)
  if (!view) return null
  if (view.code !== undefined) return { ...view, html: undefined }
  return { ...view, html: view.tokens ? renderInline(view.tokens) : '<hr>' }
}
