import { describe, expect, it } from 'vitest';
import { createRandom } from '../src/audio/random.ts';
import {
  abandon,
  begin,
  commit,
  type History,
  MOST_STEPS_BACK,
  redo,
  settle,
  steps,
  undo,
} from '../src/editor/history.ts';

const at = (x: number) => ({ x });

describe('undo and redo', () => {
  it('go back and forth over named steps', () => {
    const history = commit(commit(begin(at(0)), at(1), 'move'), at(2), 'turn');
    expect(steps(history)).toEqual({ undo: 'turn', redo: null });
    const back = undo(history);
    expect(back.now.value).toEqual(at(1));
    expect(steps(back)).toEqual({ undo: 'move', redo: 'turn' });
    expect(redo(back).now.value).toEqual(at(2));
    expect(steps(undo(undo(undo(history))))).toEqual({ undo: null, redo: 'move' });
    // Something new takes the place of what could be redone.
    expect(steps(commit(back, at(9), 'size'))).toEqual({ undo: 'size', redo: null });
  });

  it('take a whole gesture as one step', () => {
    let history = commit(begin(at(0)), at(1), 'size');
    for (let x = 2; x < 50; x++) history = commit(history, at(x), 'move', 'drag');
    history = settle(history);
    expect(history.past).toHaveLength(2);
    expect(undo(history).now.value).toEqual(at(1));
    // The next drag is a step of its own.
    const again = settle(commit(history, at(60), 'move', 'drag'));
    expect(undo(again).now.value).toEqual(at(49));
  });

  it('keep nothing of what changed nothing', () => {
    const history = undo(commit(begin(at(0)), at(1), 'move'));
    expect(commit(history, at(0), 'move')).toBe(history);
    const there = commit(begin(at(0)), at(5), 'move', 'drag');
    const back = settle(commit(there, at(0), 'move', 'drag'));
    expect(steps(back)).toEqual({ undo: null, redo: null });
    expect(abandon(there).now.value).toEqual(at(0));
    expect(abandon(settle(there)).now.value).toEqual(at(5));
  });

  it('end a gesture that is still going on', () => {
    const dragging = commit(commit(begin(at(0)), at(1), 'move', 'drag'), at(2), 'move', 'drag');
    const back = undo(dragging);
    expect(back.now.value).toEqual(at(0));
    expect(redo(back).now.value).toEqual(at(2));
  });

  it('forget only the oldest steps', () => {
    let history = begin(at(0));
    for (let x = 1; x <= MOST_STEPS_BACK + 30; x++) history = commit(history, at(x), 'move');
    expect(history.past).toHaveLength(MOST_STEPS_BACK);
    expect(history.past[0]?.value).toEqual(at(30));
  });

  it('agree with a plain list of states on any order of steps', () => {
    const random = createRandom(11);
    let history: History<{ x: number }> = begin(at(0));
    let list = [0];
    let place = 0;
    for (let n = 1; n < 3000; n++) {
      const what = random();
      if (what < 0.5 && place < MOST_STEPS_BACK) {
        list = [...list.slice(0, place + 1), n];
        place++;
        history = commit(history, at(n), 'step');
      } else if (what < 0.8) {
        place = Math.max(0, place - 1);
        history = undo(history);
      } else {
        place = Math.min(list.length - 1, place + 1);
        history = redo(history);
      }
      expect(history.now.value.x).toBe(list[place]);
    }
  });
});
