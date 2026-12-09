const test = require('node:test'); const assert = require('node:assert'); const { SpeedGovernor } = require('../src/main/speed');
test('a fast computer never changes model', () => { const g = new SpeedGovernor(); for (let i = 0; i < 40; i++) assert.equal(g.record('small', 1.2, 4, 0), null); });
test('three slow phrases in a row step down one model at a time', () => {
  const g = new SpeedGovernor(); assert.equal(g.record('small', 5, 4, 0), null); assert.equal(g.record('small', 6, 4, 0), null); assert.equal(g.record('small', 6, 4, 0), 'base');
  for (let i = 0; i < 2; i++) assert.equal(g.record('base', 6, 4, 0), null); assert.equal(g.record('base', 6, 4, 0), 'tiny');
  for (let i = 0; i < 9; i++) assert.equal(g.record('tiny', 9, 4, 0), null); // the lightest model has nowhere to go
});
test('a growing backlog counts even if single phrases look fine', () => { const g = new SpeedGovernor(); g.record('small', 1, 4, 3); g.record('small', 1, 4, 4); assert.equal(g.record('small', 1, 4, 5), 'base'); });
test('one slow phrase does not trigger a change, and recovery forgives it', () => { const g = new SpeedGovernor(); g.record('small', 8, 4, 0); for (let i = 0; i < 10; i++) assert.equal(g.record('small', 1, 4, 0), null); });
test('start-up timing: slow models are replaced before the meeting', () => {
  assert.equal(SpeedGovernor.calibrate('small', 4200), 'base'); assert.equal(SpeedGovernor.calibrate('small', 900), null); assert.equal(SpeedGovernor.calibrate('base', 2600), 'tiny'); assert.equal(SpeedGovernor.calibrate('tiny', 5000), null);
});
test('the lighter choice sticks for the next start, a new choice by the user resets it', () => {
  assert.equal(SpeedGovernor.pick('small', 'base'), 'base'); assert.equal(SpeedGovernor.pick('tiny', 'base'), 'tiny'); assert.equal(SpeedGovernor.pick('small', ''), 'small');
});
