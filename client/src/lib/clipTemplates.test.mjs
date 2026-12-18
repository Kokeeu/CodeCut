import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyClipTemplate, sliceClipTexts } from './clipTemplates.ts';
import { TEMPLATES, makeClip } from './projectDefaults.ts';

const discovery = TEMPLATES.find((template) => template.id === 'tpl-music-discovery');
const collaborative = TEMPLATES.find((template) => template.id === 'tpl-top-musical-colaborativo');
const opening = TEMPLATES.find((template) => template.id === 'tpl-opening-anime');

test('the first clip is a full-length intro and retains its source media', () => {
  const source = makeClip('file', 40, { sourceStart: 10, speed: 2 });
  const clip = applyClipTemplate(source, discovery, 0);
  assert.equal(clip.videoLayout, 'cover');
  assert.equal(clip.introEnd, undefined);
  assert.equal(clip.sourceStart, 10);
  assert.equal(clip.sourceEnd, 40);
  assert.equal(clip.id, source.id);
  assert.equal(clip.audio, source.audio);
  assert.equal(clip.templatePhase, 'intro');
  assert.deepEqual(clip.texts.map(({ text, font, color, startOffset }) => [text, font, color, startOffset]), [
    ['RECOMENDACIÓN DEL DÍA', 'spacegrotesk', '#060b15', 0],
    ['Canciones que tal vez\nno conocías', 'syne', '#ffffff', 0.16],
    ['Hoy:', 'caveat', '#34d399', 0.48],
  ]);
  assert.ok(clip.texts.every((text) => text.endOffset === 30));
  assert.equal(new Set(clip.texts.map((text) => text.id)).size, 3);
});

test('a short or single clip stays an intro without an automatic song handoff', () => {
  const clip = applyClipTemplate(makeClip('file', 1), discovery);
  assert.equal(clip.videoLayout, 'cover');
  assert.equal(clip.texts.length, 3);
  assert.deepEqual(clip.texts.map((text) => text.startOffset), [0, 0.08, 0.24]);
  assert.ok(clip.texts.every((text) => text.endOffset === 1));
});

test('song clips keep four layers with staggered entrances at each playback speed', () => {
  for (const index of [1, 2, 5]) {
    for (const speed of [0.5, 1, 2]) {
      const clip = applyClipTemplate(makeClip('song', 4, { sourceStart: 3, speed }), discovery, index);
      assert.equal(clip.videoLayout, undefined);
      assert.equal(clip.introEnd, undefined);
      assert.equal(clip.templatePhase, 'main');
      assert.deepEqual(clip.texts.map(({ dataKey, text }) => [dataKey, text]), [
        ['label', 'DESCUBRE MÚSICA'],
        ['kicker', 'AHORA SUENA'],
        ['song', 'Nombre de la canción'],
        ['artist', 'Artista'],
      ]);
      assert.deepEqual(clip.texts.map((text) => text.startOffset / speed), [0, 0.06, 0.14, 0.24]);
      assert.ok(clip.texts.every((text) => text.endOffset === 1));
    }
  }
});

test('reapplying replaces text IDs and switching to Opening Anime respects the intro option', () => {
  const clip = applyClipTemplate(makeClip('file', 12), discovery);
  const reapplied = applyClipTemplate(clip, discovery);
  assert.equal(reapplied.videoLayout, 'cover');
  assert.equal(reapplied.texts.length, 3);
  assert.notEqual(reapplied.texts[0].id, clip.texts[0].id);
  const intro = applyClipTemplate(clip, opening);
  assert.equal(intro.introEnd, undefined);
  assert.equal(intro.videoLayout, 'cover');
  assert.equal(intro.templatePhase, 'intro');
  assert.deepEqual(intro.texts.map((text) => text.text), opening.texts.filter((text) => text.phase === 'intro').map((text) => text.text));
  assert.ok(intro.texts.every((text) => text.endOffset === 12));
  const main = applyClipTemplate(intro, opening, 0, [], { includeIntro: false });
  assert.equal(main.templatePhase, 'main');
  assert.equal(main.videoLayout, undefined);
  assert.equal(main.texts.length, opening.texts.filter((text) => text.phase === 'main').length);
});

test('reapplying uses the current clip order and replaces the legacy timed intro', () => {
  const clips = [makeClip('intro', 12), makeClip('song', 8), makeClip('song2', 6)]
    .map((clip, index) => applyClipTemplate({ ...clip, introEnd: 3 }, discovery, index));
  assert.deepEqual(clips.map((clip) => clip.texts.length), [3, 4, 4]);
  assert.ok(clips.every((clip) => clip.introEnd === undefined));
  const reordered = [clips[1], clips[0], clips[2]]
    .map((clip, index) => applyClipTemplate(clip, discovery, index));
  assert.deepEqual(reordered.map((clip) => clip.fileId), ['song', 'intro', 'song2']);
  assert.deepEqual(reordered.map((clip) => clip.videoLayout), ['cover', undefined, undefined]);
  assert.deepEqual(reordered.map((clip) => clip.templatePhase), ['intro', 'main', 'main']);
  assert.deepEqual(reordered.map((clip) => clip.texts.length), [3, 4, 4]);
  assert.equal(new Set(reordered.flatMap((clip) => clip.texts.map((text) => text.id))).size, 11);
});

test('splitting retains the text of that clip without introducing another phase', () => {
  for (const index of [0, 1]) {
    const clip = applyClipTemplate(makeClip('file', 12), discovery, index);
    const firstHalf = sliceClipTexts(clip.texts, 0, 5);
    const secondHalf = sliceClipTexts(clip.texts, 5, 12);
    assert.deepEqual(firstHalf.map((text) => text.text), clip.texts.map((text) => text.text));
    assert.deepEqual(secondHalf.map((text) => text.text), clip.texts.map((text) => text.text));
    assert.deepEqual(firstHalf.map((text) => text.startOffset), clip.texts.map((text) => text.startOffset));
    assert.ok(firstHalf.every((text) => text.endOffset === 5));
    assert.ok(secondHalf.every((text) => text.startOffset === 0 && text.endOffset === 7));
  }
});

test('collaborative ratings start empty on songs, survive reapplication and stay off the intro', () => {
  const participants = [
    { id: 'ana', name: 'Ana' },
    { id: 'mateo', name: 'Mateo' },
    { id: 'leo', name: 'Leo' },
  ];
  const intro = applyClipTemplate(makeClip('intro', 12), collaborative, 0, participants);
  assert.equal(intro.collaborativeRating, null);
  const clip = applyClipTemplate(makeClip('song', 12), collaborative, 1, participants);
  assert.equal(clip.collaborativeRating.enabled, true);
  assert.deepEqual(clip.collaborativeRating.scores, { ana: '', mateo: '', leo: '' });
  assert.deepEqual(clip.texts.map((text) => text.collaborativeField), ['heading', 'position', 'song', 'artist']);
  const rated = { ...clip, collaborativeRating: { enabled: true, scores: { ana: '8.5', mateo: '0.0' } } };
  const reapplied = applyClipTemplate(rated, collaborative, 1, participants);
  assert.deepEqual(reapplied.collaborativeRating.scores, { ana: '8.5', mateo: '0.0', leo: '' });
});

test('switching away from the collaborative template removes its rating panel', () => {
  const participant = { id: 'ana', name: 'Ana' };
  const collaborativeClip = applyClipTemplate(makeClip('song', 12), collaborative, 1, [participant]);
  assert.equal(collaborativeClip.collaborativeRating.enabled, true);
  const regularClip = applyClipTemplate(collaborativeClip, opening, 1);
  assert.equal(regularClip.collaborativeRating, null);
});
