const BURST = 100;
const PER_SECOND = 20;

export class LogGate {
  #tokens = BURST;
  #at = performance.now();
  #dropped = 0;

  admit(): { open: boolean; dropped: number } {
    const at = performance.now();
    this.#tokens = Math.min(BURST, this.#tokens + ((at - this.#at) / 1000) * PER_SECOND);
    this.#at = at;
    if (this.#tokens < 1) {
      this.#dropped++;
      return { open: false, dropped: 0 };
    }
    this.#tokens--;
    const dropped = this.#dropped;
    this.#dropped = 0;
    return { open: true, dropped };
  }
}
