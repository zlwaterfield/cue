/** The browser's version of the Mac's save and open panels. */

/** Hands the browser a file to save, wherever it puts downloads. */
export function download(name: string, contents: BlobPart, type: string): void {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([contents], { type }))
  link.download = name
  link.click()
  // The browser reads it after this returns, and doesn't say when it's done.
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
}

/** Asks for a file and reads it, or null if none was chosen. Has to be called straight from a click or a key. */
export async function chooseText(accept: string): Promise<string | null> {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = accept
  const file = await new Promise<File | undefined>((resolve) => {
    input.onchange = () => resolve(input.files?.[0])
    input.oncancel = () => resolve(undefined)
    input.click()
  })
  return file ? file.text() : null
}
