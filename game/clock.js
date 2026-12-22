// The match clock (option "Game length"). It only runs while a game is being played and a person is
// connected, because the game itself pauses when nobody is there. When it reaches zero the round in
// progress is played to its end; the engine then finishes the game.
export const WARN_MINUTES = 5;

export class MatchClock {
  // onMark('warning' | 'last') is called once each, when five minutes are left and when time is up
  constructor(minutes, minuteMs, onMark) {
    this.left = minutes * minuteMs;
    this.warnAt = WARN_MINUTES * minuteMs;
    this.warned = false;
    this.last = false;
    this.since = null; // when it was last set running
    this.timer = null;
    this.onMark = onMark;
  }
  get running() { return this.since !== null; }
  remaining() { return Math.max(0, this.left - (this.running ? Date.now() - this.since : 0)); }
  run(on) {
    on = on && !this.last;
    if (on === this.running) return;
    if (!on) { this.left = this.remaining(); this.since = null; clearTimeout(this.timer); return; }
    this.since = Date.now();
    this.arm();
  }
  arm() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.tick(), Math.max(1, this.remaining() - (this.warned ? 0 : this.warnAt)));
    this.timer.unref?.();
  }
  tick() {
    if (!this.running) return;
    const left = this.remaining();
    let mark = null;
    if (left <= 0) { this.run(false); this.last = this.warned = true; mark = 'last'; }
    else {
      if (!this.warned && left <= this.warnAt) { this.warned = true; mark = 'warning'; }
      this.arm();
    }
    if (mark) this.onMark(mark);
  }
  stop() { this.run(false); }
  state() { return { remainingMs: this.remaining(), running: this.running, last: this.last }; }
}
