# 7. Motion is worked out, never recorded

A document may say how its artwork moves with the sound. A moment is worked out from the document and a time, by the same code that draws the finished sheet. Nothing is animated between two states, and nothing is stored but the settings.

```
motion: { how: 'build' | 'pass' | 'pulse', length, depth, easing, direction, phase, still }
```

The studio stays a studio for still sheets. Without a play button pressed or a moment kept, every sheet and every export is what it was before motion existed.

## How a drawing moves

- **Build up**: what has been heard stays, so the last moment is the finished sheet. **Pass by**: what is heard now stands out and dies away. **Pulse**: the whole drawing answers to the level of the sound.
- Most forms are drawn once, and each mark grows and shrinks by the time it sounds. That is cheap, and it cannot move a mark from its place.
- 22 of the 56 forms are surfaces or lines that run through the whole piece, where shrinking single marks looks broken. They are drawn again from a sound that has been turned down (`moves: 'levels'` on the form). Order, places and scale come from the whole passage, and only sizes from what is heard, so nothing jumps while it plays. Which forms do this was decided from pictures of both ways.
- A pulse is evened out until the sheet cannot flash more than three times in a second, for any sound. That is the limit of WCAG 2.3.1, counted as strictly as it can be: as if every change were a change in brightness.

## How the brief's points are served

| Asked for                           | Served by                                                                                            |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Preview in time with the sound      | The transport shows the moment of the playhead while it plays. Dragging the playhead shows any other |
| Animated parameters                 | "Pulse" and "Depth". Settings that follow the sound (ADR 0003) do so in every moment too             |
| Loops                               | "Pass by" closes its circle, and "There and back" ends where it began                                |
| Seeded motion                       | A moment depends on the document and the time alone, so the same seed gives the same film            |
| Speed                               | The length of the film. The preview goes with the sound, or it would not be in time with it          |
| Intensity, direction, phase, easing | "Depth", "Direction", "Starts at" and "How marks come and go"                                        |
| Frame rate and duration             | Chosen when a film is saved                                                                          |
| Freezing a frame                    | "Keep this moment". The kept moment is a sheet like any other, in every format and every size        |
| Reduced motion                      | With that preference set, playing a sound moves nothing but the playhead                             |

## Files

- **Numbered PNG frames** in a ZIP work in every browser and are exact, so they are always offered. More than 1800 are refused.
- **MP4 (H.264) and WebM (VP9, AV1 or VP8)** are made by the encoders of the browser through WebCodecs, where it has them for the chosen size. The dialog asks the browser first and says so when it cannot. Frames are drawn one by one and given exact times, so a slow computer takes longer and makes the same film. That is why the screen is not simply recorded with `MediaRecorder`, which drops frames.
- **Mediabunny 1.66.8** (MPL-2.0) puts the encoded frames into a file. It is loaded only when the film dialog needs it, and without its readers. The encoders of some browsers cannot make AAC. The sound of an MP4 is then Opus, and the dialog says so.
- **No animated image format.** GIF has 256 colours and rough timing, no browser can write an animated WebP or AVIF, and a film is smaller than any of them.

## Limits

A film is as good as the encoder of the browser, so its colours are not exact. A frame that has to be exact is a kept moment or a PNG frame. A film is kept in memory until it is finished.
