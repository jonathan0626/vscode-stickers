'use strict';

const path = require('node:path');
const { spawn } = require('node:child_process');
const { createInterface } = require('node:readline');

// One owned child per extension host. A replacement waits for the old process
// to exit, even when the user resumes immediately after pausing.
function createProcess(executable, dir, warn, start = spawn) {
  let active;
  let desired = 'quit';
  let state = 'idle';
  let closed = false;
  let paused = false;
  let idleTimer;
  let warnedImage = false;

  function later(fn, delay) {
    const timer = setTimeout(fn, delay);
    timer.unref?.();
    return timer;
  }

  function clearProbe(run) {
    clearTimeout(run.probe);
    run.probe = undefined;
    run.pendingPing = false;
  }

  function probe(run) {
    // Bound a stalled pipe, but start the paint deadline afresh once the
    // helper can actually receive a ping.
    clearProbe(run);
    run.probe = later(() => fail(run, 'helperTimeout'), 4000);
    if (run.blocked) run.pendingPing = true;
    else write(run, 'ping');
  }

  // Probe the drawing loop, not its stdin thread. Use a fresh grace period
  // after a long scheduling gap (such as waking the machine from sleep).
  function watch(run) {
    if (run.probe || desired === 'hide' || run.stopping) return;
    run.probe = later(() => {
      if (active !== run || run.stopping) return;
      probe(run);
    }, 8000);
  }

  function exited(run) {
    if (active !== run) return;
    clearTimeout(run.expiry);
    clearProbe(run);
    if (!run.stopping) fail(run, 'launchFailed', true);
    active = undefined;
    run.lines?.close();
    if (!closed && !paused && desired.startsWith('show ')) flush();
  }

  function stop() {
    clearTimeout(idleTimer);
    const run = active;
    if (!run || run.stopping) return;
    run.stopping = true;
    clearProbe(run);
    const child = run.child;
    // Never wait on the extension host or signal a process by image name.
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      run.expiry = later(() => {
        if (active !== run || child.exitCode !== null || child.signalCode !== null) return;
        try {
          child.kill();
        } catch {
          /* Retain ownership until the exit event. */
        }
      }, 1800);
    }
    try {
      if (child.stdin?.writable) child.stdin.end('quit\n');
    } catch {
      /* The pipe may already be closed. */
    }
    if (!child.pid || child.exitCode != null || child.signalCode != null) exited(run);
  }

  function fail(run, reason, gone = false) {
    if (run !== active || run?.stopping || closed || paused) return;
    paused = true;
    desired = 'quit';
    state =
      reason === 'layoutTimeout'
        ? 'layout-timeout'
        : reason === 'helperTimeout'
          ? 'helper-timeout'
          : 'failed';
    clearTimeout(idleTimer);
    if (!gone) stop();
    warn(reason);
  }

  function launch() {
    let child;
    try {
      child = start(executable, [dir], {
        cwd: path.dirname(executable),
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'ignore'],
      });
    } catch {
      fail(undefined, 'launchFailed');
      return;
    }
    const run = (active = { child, stopping: false, blocked: false });
    state = 'starting';
    const lost = () => fail(run, 'launchFailed');
    child.on('error', lost);
    child.once('exit', () => exited(run));
    child.once('close', () => exited(run));
    child.stdin?.on('error', lost);
    child.stdout?.on('error', lost);
    if (!child.stdin || !child.stdout) return lost();
    child.stdout.once('end', lost);
    const lines = (run.lines = createInterface({ input: child.stdout }));
    lines.on('error', lost);
    lines.on('line', (line) => {
      if (active !== run || run.stopping) return;
      if (line === 'layout-timeout') return fail(run, 'layoutTimeout');
      if (line === 'pong') {
        clearProbe(run);
        watch(run);
        return;
      }
      if (line.startsWith('error ')) return fail(run, 'renderFailed');
      state = line;
      if (line === 'invalid-image' && !warnedImage) {
        warnedImage = true;
        warn('decodeFailed');
      }
    });
  }

  function write(run, line) {
    const input = run.child.stdin;
    if (!input.writable) return fail(run, 'launchFailed');
    try {
      if (!input.write(line + '\n')) {
        run.blocked = true;
        input.once('drain', () => {
          if (run !== active || run.stopping) return;
          run.blocked = false;
          if (run.pendingPing) probe(run);
          flush();
        });
      }
    } catch {
      fail(run, 'launchFailed');
    }
  }

  function flush() {
    if (closed || paused || desired === 'quit') return;
    if (!active && desired !== 'hide') launch();
    const run = active;
    if (!run || run.stopping) return;
    watch(run);
    if (run.blocked || run.sent === desired) return;
    run.sent = desired;
    write(run, desired);
  }

  function send(line) {
    if (closed || paused || desired === line) return;
    clearTimeout(idleTimer);
    desired = line;
    if (line === 'quit') {
      state = 'hidden';
      return stop();
    }
    if (line === 'hide' && active && !active.stopping) {
      clearProbe(active);
      idleTimer = later(() => {
        if (desired === 'hide') send('quit');
      }, 15000);
    }
    flush();
  }

  return {
    send,
    resume() {
      paused = false;
    },
    isPaused: () => paused,
    getState: () => state,
    dispose() {
      closed = true;
      desired = 'quit';
      stop();
    },
  };
}

module.exports = { createProcess };
