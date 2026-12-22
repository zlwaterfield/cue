import type { ThemePreference } from '@shared/types'

/** Shows the light or dark choice (`data-theme` in the renderer's app.css), and keeps it for `public/theme.js`. */
export function applyTheme(theme: ThemePreference): void {
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem('cue:theme', theme)
  } catch {
    // Only the next page's first moment is lost.
  }
}
