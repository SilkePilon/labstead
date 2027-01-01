// biome-ignore lint/suspicious/noExplicitAny: answers of the API have no fixed shape
export type Raw = any;
export type Texts = Record<string, string>;
export interface Owner {
  kind: string;
  name: string;
  uid: string;
  apiVersion?: string;
  controller?: boolean;
}
export interface Meta {
  name: string;
  namespace?: string;
  uid: string;
  resourceVersion?: string;
  generation?: number;
  creationTimestamp?: string;
  deletionTimestamp?: string;
  labels?: Texts;
  annotations?: Texts;
  ownerReferences?: Owner[];
  finalizers?: string[];
}
export interface Condition {
  type: string;
  status: string;
  reason?: string;
  message?: string;
  lastTransitionTime?: string;
  observedGeneration?: number;
}
export interface Thing {
  apiVersion?: string;
  kind?: string;
  metadata: Meta;
  spec?: Raw;
  status?: Raw;
  data?: Texts;
  [key: string]: Raw;
}
export interface List<T = Thing> {
  metadata: { resourceVersion?: string; continue?: string; remainingItemCount?: number };
  items: T[];
}

export const timeOf = (text: string | undefined): number | undefined => {
  const time = text ? Date.parse(text) : Number.NaN;
  return Number.isFinite(time) ? time : undefined;
};
export const conditionOf = (thing: Thing | undefined, type: string): Condition | undefined =>
  (thing?.status?.conditions as Condition[] | undefined)?.find((condition) => condition.type === type);
export const ownerOf = ({ ownerReferences = [] }: Meta): Owner | undefined =>
  ownerReferences.find(({ controller }) => controller) ?? ownerReferences[0];
