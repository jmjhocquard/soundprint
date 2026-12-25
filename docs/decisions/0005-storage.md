# 5. Where documents are kept

Everything stays in the browser. There is no server to send it to.

## What is kept

One IndexedDB database, `soundprint`, through `idb`, with these stores:

- `heads`: name, dates, size, revision and a small picture of each document. The list reads only these.
- `documents`: each document as the same JSON that a file holds. It is read by the same reader as a file from a stranger, so a damaged one cannot break the studio.
- `pictures` and `sounds`, by a name made from what is in them. Two documents with the same picture share it.
- `fonts` that a person brought along. They belong to the person, not to a document.

A sound is kept as **what was measured in it** (about 2 MB, whatever its length), which is all that the artwork needs. Its audio is kept as well up to 60 MB, to be heard. Demo pieces are not kept, because they can be made again.

Files are kept as bytes with a type and not as Blobs, which not every browser can keep in a private window.

## When

- A document that nobody has touched is not kept. Looking around leaves nothing behind.
- A change is written 0.8 seconds after it was made, and during a long drag at least that often.
- A page that goes away can still write to `localStorage`, but not to IndexedDB with any certainty. So the last state is left there as a note, one for each window, and is brought in on the next visit. It is dropped as soon as the real write arrives.

## Nothing is overwritten in silence

- A document and all it uses are written in one transaction, or not at all.
- Every write names the revision it follows. If another window has written since, this window goes on with a document of its own, and says so. Merging two posters by machine would please nobody.
- A document that could not be written (no room, storage switched off) is not replaced by another until the person has decided.
- A document in a newer format is listed, can be saved as a file as it is, and is otherwise left alone. A database of a newer version is not opened, and an older window lets go of it when a newer one needs to change it.
- Deleted documents stay in a bin for 30 days.

## What a saved file contains

The document, its pictures, and what was measured in its sounds. So it looks the same wherever it is opened. It never contains audio or fonts: those belong to somebody, and a file is made to be passed on. The studio asks for them when they are needed.

## Left out

- Dexie: live queries and indexes that five stores read by key do not need (decision 2).
- Locking a document for one window. A lock that is not given back would keep a person from their own work.
