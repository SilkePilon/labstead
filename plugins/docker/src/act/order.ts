import { keyOf, type Unit } from '../apps/unit.ts';

const leads = (unit: Unit, other: Unit) =>
  (unit.place.project === other.place.project && other.place.needs.some(({ service }) => service === keyOf(unit))) ||
  isThrough(other, unit);

export const isThrough = ({ through }: Unit, { seen, name }: Unit) =>
  through !== undefined && (seen.Id.startsWith(through) || through === name);

export function startOrder(units: Unit[]): Unit[] {
  const placed: Unit[] = [];
  const visit = (unit: Unit, path: Unit[]) => {
    if (placed.includes(unit) || path.includes(unit)) return;
    for (const other of units) if (other !== unit && leads(other, unit)) visit(other, [...path, unit]);
    placed.push(unit);
  };
  for (const unit of units) visit(unit, []);
  return placed;
}

export const riders = (units: Unit[], all: Unit[]) =>
  all.filter((unit) => !units.includes(unit) && units.some((one) => isThrough(unit, one)));
