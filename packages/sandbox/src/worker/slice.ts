export class Slice {
  #limit = 0;
  #wall = 0;
  #cpu = process.threadCpuUsage();
  tripped = false;

  begin(limitMs: number): void {
    this.#limit = limitMs;
    this.#wall = performance.now();
    this.#cpu = process.threadCpuUsage();
    this.tripped = false;
  }

  over(): boolean {
    if (this.tripped) return true;
    if (performance.now() - this.#wall < this.#limit) return false;
    const { user, system } = process.threadCpuUsage(this.#cpu);
    this.tripped = (user + system) / 1000 >= this.#limit;
    return this.tripped;
  }
}
