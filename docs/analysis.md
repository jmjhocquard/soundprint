# What Soundprint measures

Everything a sheet is drawn from is measured in the browser, from the samples of the file. This page says what is measured, how closely it was found to agree with signals whose answer is known, and where it is only an estimate. The signals are computed in `tests/support/signals.ts`, and `tests/analysis.test.ts` checks the numbers in the table on every run. The other figures on this page were measured once, for 2.0.

Nothing here names a key, a genre or a mood. The app does not try to.

## How

The file is cut into 2048 equal columns of time. Two Fourier transforms run along it, usually 512 samples apart: 4096 samples long for pitch, 1024 for timing. Channels are never added together as signals, because opposite phases would cancel. Their power is averaged instead. A WAV is read at its own sample rate, between 8 and 48 kHz. Other formats are read at 44.1 kHz. The browser converts what lies above, so a 96 or 192 kHz file is measured at 48 or 44.1 kHz.

| Measurement        | What it is                                          | Measured accuracy                                                                                                                                                |
| ------------------ | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Peak, RMS          | Over all channels, against full scale               | Within 0.05 dB for tones and noise                                                                                                                               |
| Loudness over time | RMS of each column                                  | Within 0.2 dB of a known ramp                                                                                                                                    |
| Spectrum           | 96 bands, 32.7 Hz to 16.7 kHz, 66 dB deep           | Right band within 1 semitone above 170 Hz, 4 semitones below. Level differences within 0.5 dB down to 60 dB. White and pink noise slope within 0.4 dB per octave |
| Brightness         | Centre of the amplitude on the band scale           | Within 0.6 semitones for a single tone above 170 Hz                                                                                                              |
| Pitch classes      | Spectral peaks from 127 Hz to 5 kHz                 | Every note from C3 to B6, and all notes of four test chords                                                                                                      |
| Attacks            | Jumps in the spectrum, at least 50 ms apart         | Every one of an uneven rhythm in three sounds, none invented, each within 12 ms and 4 ms on average, at 44.1 kHz                                                 |
| Tempo              | Steady repetition of those jumps                    | Within 0.05 BPM from 60 to 174 BPM                                                                                                                               |
| Sections           | Where the sound changes character                   | Within 0.2 s for parts of 8 s, none in steady sound                                                                                                              |
| Balance            | Left against right energy                           | Within 0.001 along a slow pan                                                                                                                                    |
| Stereo width       | Correlation of left and right                       | Within 0.02 on average                                                                                                                                           |
| Noise              | How evenly the bins of each half octave are filled  | Below 0.03 for tones and 0.08 for a chord, above 0.88 for white and 0.7 for pink noise, 0.47 to 0.59 when tone and noise are equally strong                      |
| Repetition         | How surely a moment comes back after something else | Above 0.95 for a part that returns, below 0.15 for one that does not, 0 for a held tone                                                                          |

The spectrum, RMS and noise were also computed a second time with NumPy, for all built-in pieces and test music, and agree to the last printed digit. On ten computed pieces with clear attacks, the attacks agree with librosa 1.1.0 to an F-score of 0.88 to 1.00 within 50 ms. On sustained music librosa reports many more, most of them swells and flicker, which are left out here on purpose. Where both give a tempo they agree within 2%, except twice, where one gave half of the other. Pitch classes are alike to a cosine of 0.5 to 1.0.

Brightness is not the textbook centroid, which is an average in hertz. This one is an average on the pitch scale. The two rise and fall together in most music (median rank correlation 0.79) but not in all of it, and in the jazz piece not at all. It is validated on single tones only.

## What is only an estimate

- **Tempo.** Half and double time are both fair readings, and the one nearer to 120 wins: 185 BPM is given as 92.5. A tempo that changes gives one of the values, with less confidence. Beats that are 20 ms loose bring the confidence from about 1 down to 0.3, and below 0.3 no tempo is given. Attacks scattered at random never gave one. The number is printed only above 0.4. Beats themselves are not located.
- **Weak pulses.** Below a confidence of 0.4 a tempo also needs one attack in every four beats. Without that, the vibrato of a solo voice was read as 166 BPM.
- **Attacks.** Soft entries of voices and bowed strings are often missed. Hits buried in noise as loud as they are get lost.
- **Sections** follow changes of sound. They are not verses and choruses.

## Known limits

- **Low notes.** Under about 170 Hz the bands are narrower than the transform can tell apart. A single tone spreads over its neighbours and reads about 2 dB too low at 300 Hz and 5 dB at 100 Hz. Notes under 127 Hz count towards the pitch classes only through their overtones.
- **Low sample rates.** The timing window lasts longer there, so attacks land early: by about 5 ms at 32 kHz, 11 at 22 kHz, 30 at 11 kHz and 50 at 8 kHz. At 8 kHz, attacks closer than about 65 ms merge.
- **Level.** The search for attacks depends on how loud the file is, as it did in 1.1, because changing that would change sheets people already shared. At -12 dBFS, rhythmic pieces keep more than nine tenths of the attacks they have at full scale. At -24 dBFS they keep 55 to 95%, and soft music may keep none. Music is rarely mastered that low, but raw recordings can be.
- **Quiet files.** Files that peak below -24 dBFS are lifted before attacks are looked for, little by little, and from -36 dBFS down they give what the same sound gives at full scale. So a file just above -24 dBFS gives fewer attacks than a much quieter one. Up to version 1.1, quiet files gave few attacks or none, so their sheets look different now.
- **Constant offset** in a recording counts towards peak and RMS, as it does on other meters.
- **Peak** is the largest sample. The curve between samples can be up to 3 dB higher for a tone near a quarter of the sample rate.
- **More than two channels.** Level and spectrum use all of them. Balance and width use the first two.
- **Width** says that left and right are unlike. A sound in one channel only is therefore wide, and its balance tells which side. In files shorter than a minute, single columns hold few periods of a low note, and their correlation wavers.
- **Noise** takes a glide of several octaves a second for noise, and all sound under 256 Hz for pitched. Unrelated noise in two channels reads up to 0.06 higher than in one. The hiss in a pause is noise as well, so where it steers a drawing it fades out between 24 and 48 dB under the loudest moment.
- **Repetition** compares 256 moments of the chosen passage. In a long passage, one moment spans several beats.

## Files

The content of a file decides how it is read, not its name. WAV, MP3, FLAC, AAC, M4A, Ogg Vorbis, Opus and WebM were read in Chromium and Firefox, up to 5.1 channels, also with a wrong extension. AIFF, and AIFC that is not packed, are turned into WAV on your computer first, because only Safari knows them. ALAC and ADPCM WAV were refused by both. Safari was not tried.

A file that was cut off is measured as far as the browser decodes it: MP3, Opus and WAV work, Ogg Vorbis and M4A do not. A FLAC is first trimmed to its last whole frame, because Firefox refuses it otherwise. Soundprint then says that something is missing, and how much where the file states its own length. It finds out from the file: the length that FLAC and most MP3 files state, the size that WAV, AIFF, M4A and WebM state, and the mark that Ogg puts on its last page. An MP3 without such a header, an AAC stream and a WebM of a live recording say nothing about their end, so nothing can be said about it.

Samples that are not numbers count as silence, and so do those above ten thousand million, which only a damaged floating point file holds. Files over 120 MB, 10 minutes or 256 MB of decoded audio are refused, before decoding wherever the file states its length and channels. AAC does not, so a long surround file is only refused after it was decoded.

`tests/ingestion.test.ts` measures silence, single samples, random bits, 32 channels and other odd input, draws each, and checks that every coordinate is finite.

## Cost

Ten minutes of stereo at 44.1 kHz take about 1.8 s of processor time to measure on a desktop computer, the same as in version 1.1. The browser holds the decoded file, and the worker that measures it only a few seconds at a time. Measuring the noise costs less than the difference between two runs. A quiet file takes about 0.2 s and up to 55 MB more, because its attacks are looked for a second time. Repetition is worked out from the finished map when a sheet uses it, in about 20 ms.
