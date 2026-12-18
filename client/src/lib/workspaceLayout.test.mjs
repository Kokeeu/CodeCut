import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WORKSPACE_LAYOUT_DEFAULTS,
  WORKSPACE_LAYOUT_STORAGE_KEY,
  readWorkspaceLayout,
  sanitizeWorkspaceLayout,
  writeWorkspaceLayout,
} from './workspaceLayout.ts';

function createStorage(initialValue) {
  const values = new Map();
  if (initialValue !== undefined) values.set(WORKSPACE_LAYOUT_STORAGE_KEY, initialValue);
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
}

test('workspace layout clamps dimensions and restores boolean visibility', () => {
  assert.deepEqual(sanitizeWorkspaceLayout({
    leftWidth: 20,
    rightWidth: 900,
    timelineHeight: 300,
    leftOpen: false,
    rightOpen: true,
  }), {
    leftWidth: 240,
    rightWidth: 440,
    timelineHeight: 300,
    mobileTimelinePercent: 35,
    timelines: {},
    leftOpen: false,
    rightOpen: true,
  });
});

test('mobile timeline height is clamped independently of desktop height', () => {
  for (const [input, expected] of [[10, 20], [42, 42], [90, 55], ['invalid', 35]]) {
    const layout = sanitizeWorkspaceLayout({ mobileTimelinePercent: input, timelineHeight: 300 });
    assert.equal(layout.mobileTimelinePercent, expected);
    assert.equal(layout.timelineHeight, 300);
  }
});

test('workspace layout persists separate timeline preferences for each project', () => {
  const storage = createStorage();
  writeWorkspaceLayout(storage, {
    mobileTimelinePercent: 48,
    timelines: {
      first: { marks: [4, 2, 4, -1], locked: ['video'], magnet: false },
      second: { modes: { text: 'folded' }, marks: [1] },
    },
  });
  const { timelines, mobileTimelinePercent } = readWorkspaceLayout(storage);
  assert.equal(mobileTimelinePercent, 48);
  assert.deepEqual(timelines.first.marks, [2, 4]);
  assert.deepEqual(timelines.first.locked, ['video']);
  assert.equal(timelines.first.magnet, false);
  assert.equal(timelines.first.modes.text, 'open');
  assert.deepEqual(timelines.second.marks, [1]);
  assert.equal(timelines.second.modes.text, 'folded');
  assert.deepEqual(timelines.second.locked, []);
  assert.equal(timelines.second.magnet, true);
});

test('workspace layout falls back safely for invalid persisted data', () => {
  assert.deepEqual(readWorkspaceLayout(createStorage('{invalid')), WORKSPACE_LAYOUT_DEFAULTS);
  assert.deepEqual(readWorkspaceLayout(createStorage(JSON.stringify({ leftWidth: 'wide' }))), WORKSPACE_LAYOUT_DEFAULTS);
});

test('workspace layout writes a normalized snapshot', () => {
  const storage = createStorage();
  writeWorkspaceLayout(storage, { ...WORKSPACE_LAYOUT_DEFAULTS, timelineHeight: 999 });
  assert.equal(readWorkspaceLayout(storage).timelineHeight, 420);
});
