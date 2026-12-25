import { same } from '../doc/page.ts';

/** What all of the selected objects have in common, or null when they differ. */
export function shared<O, T>(objects: readonly O[], read: (object: O) => T): T | null {
  const value = read(objects[0] as O);
  return objects.every((object) => same(read(object), value)) ? value : null;
}
