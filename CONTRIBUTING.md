# Contributing

Bug reports, ideas and changes are welcome. Open an [issue](https://github.com/jmjhocquard/soundprint/issues) first if a change is large, so that nobody does work for nothing.

**A report** helps most with the browser and system you use, what you did, what you expected and what happened. If a sheet shows the fault, attach it with **Save as a file**. It holds your pictures and the file name of your sound, but never the audio.

**A change** should pass `pnpm check`. [Development](docs/development.md) says how to run and extend the studio, and [how it is built](docs/architecture.md) where things are. Please add a test for what you change, and look at the result with several sounds and sizes of sheet.

- The same sound and settings must always give the same sheet. Drawings recorded from earlier versions are compared number by number.
- Nothing a person opens may leave their computer. No analytics, no requests to other sites.
- Fonts, sounds and pictures need a free licence and a source that can be checked.

**Security:** if you find a weakness, please open an issue that says so without the details. You will be asked for them in private.
