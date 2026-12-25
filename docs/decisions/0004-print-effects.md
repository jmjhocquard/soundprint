# 4. Surfaces and print effects

Status: accepted for 2.0.

Every effect is a layer or a setting of one object, never a filter over the finished sheet. Each can be hidden, changed or removed by itself, and a print finish is only a set of such layers put there together.

| Effect                                                   | How it is made                                                 | In SVG and PDF           |
| -------------------------------------------------------- | -------------------------------------------------------------- | ------------------------ |
| Paper grain, fine and coarse film grain, fibres, speckle | Texture layer, drawn from a seed                               | Picture                  |
| Photocopy, screen-print mesh                             | Texture layer                                                  | Picture                  |
| Halftone, for pictures                                   | Dots on a turned grid                                          | Shapes                   |
| Dithering, for pictures                                  | Two tones, the error handed on to the neighbours               | Picture                  |
| Stippling                                                | Artwork made of dots                                           | Shapes                   |
| Registration offset                                      | Each ink of an artwork after the first is moved                | Shapes                   |
| Overprint                                                | Inks multiply with what is under them                          | Shapes with a blend mode |
| Separation into few inks                                 | One, two or three tones for the palette, with offset and grain | As its parts             |
| Ink density                                              | Opacity of an object, and grain in the colour of the paper     | As its parts             |

The size of a grain is given in millimetres and the pattern follows from the seed. The same sheet therefore has the same surface at every export resolution.

## Left out

- **Ink spread.** It would thicken every outline by a fixed width. For text and shapes an outline in the same colour does this already. For an artwork with thousands of marks it would double the size of vector files for a change that is hardly seen.
- **Chromatic offsets of red, green and blue.** That is a fault of screens and lenses, not of printing with inks. The registration offset is the same idea with the inks of the sheet.

## What is not claimed

The finishes are called after printing processes because they look like them. No press, paper or ink was measured, and the studio says so next to them. Colours are screen colours (sRGB). A proof from the printer is still needed.
