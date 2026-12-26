'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { createProcess } = require('../extension/lib/overlay-process');

function fixture(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const helpers = [],
    warnings = [];
  const control = createProcess(
    'test.exe',
    'images',
    (reason) => warnings.push(reason),
    () => {
      const child = Object.assign(new EventEmitter(), {
        pid: helpers.length + 1,
        exitCode: null,
        signalCode: null,
        stdout: new PassThrough(),
        stdin: new PassThrough(),
        lines: [],
        kills: 0,
        kill() {
          this.kills++;
        },
      });
      child.stdin.on('data', (line) => child.lines.push(line.toString().trim()));
      helpers.push(child);
      return child;
    }
  );
  control.send('show first');
  t.after(() => control.dispose());
  return { helpers, first: helpers[0], warnings, control, tick: (ms) => t.mock.timers.tick(ms) };
}

test('a stalled paint loop pauses once, closes only its child, then requires a manual retry', (t) => {
  const { first, helpers, control, tick, warnings } = fixture(t);
  first.stdout.write('visible\n');
  tick(8000);
  assert.equal(first.lines.at(-1), 'ping');
  for (let i = 0; i < 500; i++) control.send('show ' + i);
  tick(4000);
  assert.equal(control.getState(), 'helper-timeout');
  assert.equal(first.lines.at(-1), 'quit');
  first.stdout.write('pong\n');
  tick(1800);
  assert.equal(first.kills, 1);
  first.emit('exit');
  for (let i = 0; i < 1000; i++) control.send('show ' + i);
  assert.equal(helpers.length, 1);
  assert.deepEqual(warnings, ['helperTimeout']);
  control.resume();
  control.send('show retry');
  assert.equal(helpers.length, 2);
  assert.equal(helpers[1].kills, 0);
});

test('rapid toggles never overlap processes and only the latest visible selection is started', (t) => {
  const { helpers, control, first, warnings, tick } = fixture(t);
  for (let i = 0; i < 1000; i++) {
    control.send('quit');
    control.send('show ' + i);
  }
  assert.equal(helpers.length, 1);
  assert.deepEqual(first.lines, ['show first', 'quit']);
  first.emit('exit');
  first.emit('close');
  first.stdout.write('layout-timeout\n');
  assert.equal(helpers.length, 2);
  assert.deepEqual(helpers[1].lines, ['show 999']);
  tick(2000);
  assert.equal(first.kills, 0);
  control.send('quit');
  control.send('show third');
  control.send('hide');
  helpers[1].emit('exit');
  assert.equal(helpers.length, 2);
  assert.deepEqual(warnings, []);
});

test('a full pipe retains one pending message and stops probing when hidden', (t) => {
  const { control, first, warnings, tick } = fixture(t);
  const drain = blockPipe(first);
  for (let n = 0; n < 10000; n++) control.send('show ' + n);
  assert.deepEqual(first.lines, ['show first', 'show 0']);
  drain();
  assert.equal(first.lines.at(-1), 'show 9999');
  tick(8000);
  first.stdout.write('visible\npong\n');
  assert.equal(control.getState(), 'visible');
  tick(7999);
  control.send('hide');
  tick(14999);
  assert.equal(first.lines.at(-1), 'hide');
  tick(1);
  assert.equal(first.lines.at(-1), 'quit');
  assert.deepEqual(warnings, []);
});

function blockPipe(child) {
  const write = child.stdin.write.bind(child.stdin);
  child.stdin.write = (line) => {
    write(line);
    return false;
  };
  return () => {
    child.stdin.write = write;
    child.stdin.emit('drain');
  };
}

test('a delayed drain gives the paint loop a full response window from the actual ping', (t) => {
  const { control, first, warnings, tick } = fixture(t);
  const drain = blockPipe(first);
  control.send('show busy');
  tick(8000);
  control.send('show next');
  control.send('show latest');
  tick(3999);
  assert.equal(first.lines.at(-1), 'show busy');
  drain();
  assert.deepEqual(first.lines, ['show first', 'show busy', 'ping', 'show latest']);
  tick(3999);
  first.stdout.write('visible\npong\n');
  tick(8000);
  assert.equal(first.lines.at(-1), 'ping');
  assert.equal(control.isPaused(), false);
  assert.deepEqual(warnings, []);
});

test('a permanently blocked pipe still times out without sending a probe after shutdown', (t) => {
  const { control, first, warnings, tick } = fixture(t);
  const drain = blockPipe(first);
  control.send('show busy');
  tick(8000);
  tick(4000);
  assert.equal(control.isPaused(), true);
  drain();
  assert.deepEqual(first.lines, ['show first', 'show busy', 'quit']);
  assert.deepEqual(warnings, ['helperTimeout']);
});

test('hiding the overlay cancels a pending probe even if the pipe later drains', (t) => {
  const { control, first, warnings, tick } = fixture(t);
  const drain = blockPipe(first);
  control.send('show busy');
  tick(8000);
  control.send('hide');
  drain();
  tick(4000);
  assert.deepEqual(first.lines, ['show first', 'show busy', 'hide']);
  assert.deepEqual(warnings, []);
});

test('a closed pipe, failed draw or unexpected exit cannot cause a restart loop', (t) => {
  const { control, helpers, warnings, tick } = fixture(t);
  const failures = [
    (child) => child.stdout.emit('error', Error('closed')),
    (child) => child.stdin.emit('error', Error('closed')),
    (child) => child.stdout.write('error OutOfMemoryException\n'),
    (child) => child.emit('exit', 1),
  ];
  for (const [i, fail] of failures.entries()) {
    const child = helpers[i];
    fail(child);
    child.emit('exit');
    control.send('show accidental');
    assert.equal(helpers.length, i + 1);
    assert.equal(control.isPaused(), true);
    assert.equal(warnings.length, i + 1);
    control.resume();
    control.send('show retry');
  }
  tick(1800);
  assert.deepEqual(warnings, ['launchFailed', 'launchFailed', 'renderFailed', 'launchFailed']);
  assert.ok(helpers.every((child) => child.kills === 0));
});

test('a synchronous launch failure is contained and disposal cancels a pending restart', (t) => {
  let attempts = 0;
  const failed = createProcess(
    'test.exe',
    '',
    () => {},
    () => {
      attempts++;
      throw Error('missing binary');
    }
  );
  for (let i = 0; i < 100; i++) failed.send('show first');
  assert.equal(attempts, 1);
  assert.equal(failed.isPaused(), true);
  failed.dispose();
  const { control, helpers, first } = fixture(t);
  control.send('quit');
  control.send('show second');
  control.dispose();
  first.emit('exit');
  assert.equal(helpers.length, 1);
});
