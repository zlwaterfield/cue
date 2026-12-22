// The light or dark choice, before anything is drawn: the setting itself is in the database,
// which opens too late to avoid a flash of the other one. `src/theme.ts` leaves it here.
try {
  document.documentElement.dataset.theme = localStorage.getItem('cue:theme') ?? 'system'
} catch {
  // Storage is turned off, so follow the system.
}
