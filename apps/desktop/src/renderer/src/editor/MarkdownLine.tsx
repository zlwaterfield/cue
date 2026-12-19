import { lazy, Suspense } from 'react'
import type { ISODate } from '@shared/types'
import { backend } from '../data/backend'
import { showToast } from '../store/ui'
import { controller } from './controller'
import { offsetWithin, rangeFromPoint } from './dom'
import { beginTextPointer } from './pointer'
import type { preview } from './markdown'

const HighlightedCode = lazy(() => import('./HighlightedCode'))

type Preview = NonNullable<ReturnType<typeof preview>>

export function MarkdownLine({ id, date, text, view }: { id: string; date: ISODate; text: string; view: Preview }) {
  const edit = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return
    const link = (e.target as Element).closest('a')
    if (link && e.metaKey) {
      e.preventDefault()
      void backend.openExternal(link.href)
      return
    }
    beginTextPointer(e, id, date)
    if (e.defaultPrevented) return
    e.preventDefault()
    const el = e.currentTarget
    const hit = rangeFromPoint(e.clientX, e.clientY)
    const visible = el.textContent ?? ''
    const count = hit && el.contains(hit.node) ? offsetWithin(el, hit.node, hit.offset) : visible.length
    // Map displayed characters back through the hidden Markdown delimiters.
    let at = view.offset
    if ('code' in view) at += count
    else {
      for (let i = 0; i <= count && i < visible.length; i++) {
        const next = text.indexOf(visible[i], at)
        if (next >= 0) at = next + (i < count ? 1 : 0)
      }
    }
    controller.focusText(id, at)
  }

  if (view.code === undefined) {
    return (
      <div className={'md-body md-' + view.kind} onMouseDown={edit} onClick={e => e.preventDefault()}
        dangerouslySetInnerHTML={{ __html: view.html }} />
    )
  }
  return (
    <div className="md-block">
      <div className="md-bar">
        <span>{view.language || 'code'}</span>
        <button tabIndex={-1} onMouseDown={e => e.preventDefault()} onClick={async () => {
          await backend.clipboardWrite(view.code)
          showToast('Code copied')
        }}>Copy code</button>
      </div>
      <div className="md-body md-code" onMouseDown={edit}>
        <Suspense fallback={view.code}>
          {view.language ? <HighlightedCode code={view.code} language={view.language} /> : view.code}
        </Suspense>
      </div>
    </div>
  )
}
