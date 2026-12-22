/**
 * A question over everything else, the browser's version of the Mac's alerts. Resolves with
 * the chosen button, or null if it was dismissed.
 */
export function ask(title: string, detail: string, buttons: string[]): Promise<string | null> {
  return new Promise((resolve) => {
    const dialog = document.createElement('dialog')
    dialog.className = 'sheet is-bare'
    dialog.setAttribute('aria-label', title)
    // The rest is `.sheet`'s: a dialog brings its own border, padding and colors.
    dialog.style.cssText = 'border: 0; padding: 22px; margin: 22vh auto auto; color: var(--text)'

    const heading = document.createElement('div')
    heading.className = 'setting-label'
    heading.textContent = title
    const text = document.createElement('p')
    text.className = 'setting-help'
    text.textContent = detail
    const row = document.createElement('div')
    row.className = 'button-row'
    row.style.cssText = 'justify-content: flex-end; margin-top: 18px'
    for (const label of buttons) {
      const button = document.createElement('button')
      button.className = 'button'
      button.textContent = label
      button.onclick = () => dialog.close(label)
      row.append(button)
    }
    dialog.append(heading, text, row)

    // Cue's own shortcuts listen on the window, and Escape there would close Settings too.
    dialog.addEventListener('keydown', (event) => event.stopPropagation())
    dialog.addEventListener('close', () => {
      dialog.remove()
      resolve(dialog.returnValue || null)
    })
    document.body.append(dialog)
    dialog.showModal()
  })
}
