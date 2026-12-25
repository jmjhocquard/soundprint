# 3. Mapping sound to graphic parameters

Status: accepted for 2.0.

A mapping joins one measured track (level, brightness, change, low, middle and high energy, stereo width and so on) to one target of one artwork object. It holds an input range, an output range, inversion, smoothing, threshold, curve and steps, and may combine two tracks.

There are two kinds of target:

- **Live parameters.** A family asks for `dial(id, time)` instead of a fixed number wherever a parameter may change along the sound. Only parameters a family reads this way are offered as targets.
- **Marks.** One pass after any family changes marks by the time they carry: weight, size, rotation, density, opacity and place on the colour ramp. A form lists the ones that make sense for it. Moving the pieces of a continuous line apart, for example, is not offered.

Colour and opacity are cut into at most 16 steps, so an artwork stays a short list of flat layers that print, export and overprint like any other.
