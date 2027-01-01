import { type FieldInfo, isMeasured, type Kind } from '@labstead/sdk';

export interface Shape {
  kind: Kind;
  owner: string;
  fields: [name: string, field: FieldInfo][];
  known: Set<string>;
  history: string[];
  refs: [name: string, field: FieldInfo][];
  places: string[];
  sure: string[];
  likely: string[];
  together: string[];
  lasting: boolean;
  brief: boolean;
}

export const baseFields = ['id', 'name', 'link', 'logo', 'app', 'machine', 'cannot'];

const hasRef = (field: FieldInfo): boolean =>
  field.type === 'ref' || field.type === 'refs' || Object.values(field.fields ?? {}).some(hasRef);

function shapeOf(kind: Kind, owner: string): Shape {
  const fields = Object.entries(kind.fields as Record<string, FieldInfo>);
  const names = (pass: (field: FieldInfo) => boolean) =>
    fields.filter(([, field]) => pass(field)).map(([name]) => name);
  return {
    kind,
    owner,
    fields,
    known: new Set([...baseFields, ...fields.map(([name]) => name)]),
    history: names((field) => field.history === true && isMeasured(field)),
    refs: fields.filter(([, field]) => hasRef(field)),
    places: names((field) => field.type === 'address' || field.type === 'addresses'),
    sure: kind.same?.sure ?? [],
    likely: kind.same?.likely ?? [],
    together: kind.same?.with ?? [],
    lasting: kind.same !== undefined || kind.state !== undefined,
    brief: kind.brief === true,
  };
}

export const createShapes = () => {
  const shapes = new Map<string, Shape>();
  return {
    get: (id: string) => shapes.get(id),
    all: () => [...shapes.values()],
    learn(kinds: Kind[], owner: string): Shape[] {
      const fresh = kinds.filter((kind) => {
        const known = shapes.get(kind.id);
        return !known || known.owner === owner;
      });
      return fresh.map((kind) => {
        const shape = shapeOf(kind, owner);
        shapes.set(kind.id, shape);
        return shape;
      });
    },
  };
};
export type Shapes = ReturnType<typeof createShapes>;
