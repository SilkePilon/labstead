const Real = globalThis.Date;
const start = Number(globalThis.process?.env.SHOT_TIME ?? globalThis.SHOT_TIME);
const ahead = start - Real.now();

globalThis.Date = class Moment extends Real {
  constructor(...parts) {
    if (parts.length > 0) super(...parts);
    else super(Real.now() + ahead);
  }
  static now() {
    return Real.now() + ahead;
  }
};
