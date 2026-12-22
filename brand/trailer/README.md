# Launch trailer

A 50-second launch trailer for Cue, cut for a post on X, in the style of an
open-world game reveal: a Florida coast at dawn, the bay at night, a causeway
full of light trails, big condensed captions slammed on the beat. The app is
the hero of every shot.

| File | What it is |
| --- | --- |
| `cue-trailer-x.mp4` | 1920 × 1080, H.264 High, 30 fps, AAC 320k. The one to upload to X. |
| `cue-trailer-poster.png` | The end card at 1920 × 1080, for a thumbnail |

The 3840 × 2160 master (H.264 High 5.1, heavier grain) is too big for the
repository: `pnpm trailer` writes it to `.trailer/cue-trailer-4k.mp4`.

## The cut

At 100 BPM a bar is 2.4 s, and every cut, caption and hit sits on that grid.

| Time | Shot | Says |
| --- | --- | --- |
| 0:00 | Dawn over the water, palms, a boom on the first frame | Every day / is a page. |
| 0:04.8 | The Mac window rises out of the sunrise, a day being typed | No projects. No tags. No priorities. Just the day. |
| 0:12 | Close on a checkbox | Check it off. ⌘↩ |
| 0:14.4 | Sunset; a to-do flies to tomorrow | Not today? Tomorrow. ⌘D |
| 0:19.2 | Night: dark mode over the blurred bay, "move to fri" | One palette. ⌘K / It knows dates. |
| 0:22.8 | ⌘E opens scratch: a text pasted in, finished, cleared | Scratch, for everything else. ⌘E / Paste it. Fix it. Clear it. |
| 0:26.4 | The causeway, light trails | 240 ms / 1.5 ms / Fast, or it isn't done. |
| 0:31.2 | The iPhone at dusk, a swipe to tomorrow | On your iPhone / Synced in a second |
| 0:36 | The Mac, the web app in a browser and the iPhone, one a beat | Mac. Web. iPhone. |
| 0:38.4 | Four cuts, one a beat | Find anything. Every shortcut. Move to any date. Light or dark. |
| 0:40.8 | Last light | Free. Offline. No account. |
| 0:43.2 | The logo after a beat of silence | OUT NOW · Free for Mac, web and iPhone · usecue.today |

The first second carries a caption and a boom so it stops a scroll, and every
caption is readable with the sound off, since X autoplays muted.

## Rebuilding it

```sh
pnpm trailer                                       # the whole film: 4K, the cut for X, the poster
node brand/trailer/render.mjs --encode             # score and encode again, without drawing frames
node brand/trailer/render.mjs --still 1.5,19.7     # 4K stills, into .trailer/stills
node brand/trailer/render.mjs --from 22.8 --to 26.4 --draft # 0:22.8–0:26.4 at 1080p
node brand/trailer/render.mjs --score              # just the music, .trailer/score.wav
```

Needs `ffmpeg` on PATH and Playwright's Chromium (the global `playwright`
package, or the one `apps/desktop` installs). No GPU: WebGL runs on
SwiftShader. A full render takes about 15 minutes on 4 cores. Working files
land in `.trailer/`, which is not committed.

| File | Does |
| --- | --- |
| `stage.html` | The frame: WebGL sky, 2D paint layer, the app UI, titles, letterbox |
| `film.js` | The edit: timeline, captions, shots, camera moves. `FILM.seek(t)` draws one frame |
| `sky.js` | Fragment shaders: the ocean (sun, clouds, waves, glitter, coast) and the night bay skyline |
| `world.js` | Painted elements: palms, birds, lens flares, bokeh, neon, fireworks, the highway |
| `ui.js` | The Mac window and the iPhone, replaying a scripted day |
| `score.js` | The music, synthesized in an `OfflineAudioContext` |
| `render.mjs` | Serves the repo, screenshots each frame at 3840 × 2160, scores and encodes |

## Rules it follows

- **It's original.** It borrows the mood of a big game trailer (sun, palms,
  neon, slammed captions, letterbox), not any game's name, logo, characters,
  type, music or footage. The title face is Anton (SIL OFL, `fonts/`), and
  the score is synthesized from scratch, with no samples.
- **The mark is the brand's mark.** The end card uses
  `brand/logo/cue-lockup-on-dark.svg` as it is, in #ECECEF on Night, with the
  caret. It scales in; nothing is drawn on it.
- **The app is drawn, not filmed.** Unlike `brand/video/`, the window and the
  phone are HTML replicas built from the app's tokens in
  `apps/desktop/src/renderer/src/styles/app.css` and the App Store screenshots,
  so the camera can fly around them in 3D at 4K. The words, dates and
  shortcuts are the app's own. Off a Mac, Inter stands in for SF. The web
  app is the same window in a browser; its address is `WEB_ADDRESS` in
  `film.js`, and it shows a day of its own, since the web app doesn't sync yet.
- **Big type for a phone.** Captions are seven words or fewer and at least
  120 px tall at 1080p.
- **It plays loud enough.** The mix is voiced for phone speakers, at about
  −14 LUFS with peaks at −1 dBFS.
