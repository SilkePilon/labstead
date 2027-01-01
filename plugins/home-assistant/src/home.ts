import type { Draft } from '@labstead/sdk';
import type { camera, issue, light, powerMeter, printer, scene, sensor, update, workflow } from '@labstead/sdk/kinds';
import { type EnergyPlan, meterItems, meterThings, planEnergy } from './energy.ts';
import { type House, readHouse, type Thing } from './house.ts';
import { type Lamp, lightItems, planLights } from './lights.ts';
import { type HomeLab, pageAt } from './options.ts';
import { type Printer, planPrinters, printerItems } from './printers.ts';
import { repairItems } from './repairs.ts';
import {
  cameraItems,
  planAutomations,
  planCameras,
  planScenes,
  sceneItems,
  traceKey,
  workflowItem,
} from './routines.ts';
import { planSensors, type SensorPlan, sensorIssues, sensorItems } from './sensors.ts';
import type { Session } from './session.ts';
import { planUpdates, readNotes, updateItems } from './updates.ts';

export interface Lists {
  light: Draft<typeof light>[];
  scene: Draft<typeof scene>[];
  sensor: Draft<typeof sensor>[];
  camera: Draft<typeof camera>[];
  powerMeter: Draft<typeof powerMeter>[];
  printer: Draft<typeof printer>[];
  workflow: Draft<typeof workflow>[];
  issue: Draft<typeof issue>[];
  update: Draft<typeof update>[];
}
export type Kind = keyof Lists;

export class Home {
  readonly house: House;
  readonly feeds = new Map<string, Set<Kind>>();
  readonly #lab: HomeLab;
  readonly #lamps: Lamp[];
  readonly #sensors: SensorPlan;
  readonly #energy: EnergyPlan;
  readonly #printers: Printer[];
  readonly #scenes: Thing[];
  readonly #cameras: Thing[];
  readonly #automations: Thing[];
  readonly #updates: Thing[];

  constructor(lab: HomeLab, house: House) {
    this.#lab = lab;
    this.house = house;
    this.#lamps = planLights(house);
    this.#sensors = planSensors(house);
    this.#energy = planEnergy(house);
    this.#printers = planPrinters(house);
    this.#scenes = planScenes(house);
    this.#cameras = planCameras(house);
    this.#automations = planAutomations(house);
    this.#updates = planUpdates(house);
    this.#feed(
      'light',
      this.#lamps.map(({ thing }) => thing),
    );
    this.#feed(
      'sensor',
      this.#sensors.measures.flatMap(({ thing, battery }) => [thing, battery]),
    );
    this.#feed('issue', [
      ...this.#sensors.flatBatteries,
      ...this.#sensors.measures.filter(({ type }) => type === 'alarm').map(({ thing }) => thing),
    ]);
    this.#feed('powerMeter', meterThings(this.#energy));
    this.#feed(
      'printer',
      this.#printers.flatMap(({ parts }) => parts),
    );
    this.#feed('scene', this.#scenes);
    this.#feed('camera', this.#cameras);
    this.#feed('workflow', this.#automations);
    this.#feed('update', this.#updates);
    for (const id of house.things.keys()) if (!this.feeds.has(id)) house.things.delete(id);
    house.byDevice.clear();
  }

  #feed(kind: Kind, things: (Thing | undefined)[]): void {
    for (const thing of things)
      if (thing) this.feeds.set(thing.id, (this.feeds.get(thing.id) ?? new Set<Kind>()).add(kind));
  }

  readonly #link = ({ id, domain, device, state: { a } }: Thing): string => {
    const own = typeof a.id === 'string' ? encodeURIComponent(a.id) : undefined;
    if (domain === 'automation' && own) return pageAt(this.#lab, `/config/automation/edit/${own}`);
    if (domain === 'scene' && own) return pageAt(this.#lab, `/config/scene/edit/${own}`);
    if (domain === 'script')
      return pageAt(this.#lab, `/config/script/edit/${encodeURIComponent(id.slice('script.'.length))}`);
    return device
      ? pageAt(this.#lab, `/config/devices/device/${encodeURIComponent(device.id)}`)
      : pageAt(this.#lab, `/history?entity_id=${encodeURIComponent(id)}`);
  };

  readNotes = (session: Session) => readNotes(session, this.#updates, this.house.notes);

  automation = (id: string) => this.#automations.find((thing) => thing.id === id);

  list<K extends Kind>(kind: K): Lists[K] {
    const makers: { [Key in Kind]: () => Lists[Key] } = {
      light: () => lightItems(this.#lamps, this.#link),
      scene: () => sceneItems(this.#scenes, this.#link),
      sensor: () => sensorItems(this.#sensors, this.house.config.unit_system.temperature, this.#link),
      camera: () => cameraItems(this.#cameras, this.#link),
      powerMeter: () => meterItems(this.#energy, pageAt(this.#lab, '/energy')),
      printer: () => printerItems(this.#printers, this.#link),
      workflow: () =>
        this.#automations.map((thing) => workflowItem(thing, this.house.traces.get(traceKey(thing)), this.#link)),
      issue: () => [
        ...repairItems(this.house, pageAt(this.#lab, '/config/repairs')),
        ...sensorIssues(this.#sensors, this.#link),
      ],
      update: () => updateItems(this.#updates, this.house.notes, pageAt(this.#lab, '/config/updates')),
    };
    return makers[kind]();
  }

  all(): Lists {
    return {
      light: this.list('light'),
      scene: this.list('scene'),
      sensor: this.list('sensor'),
      camera: this.list('camera'),
      powerMeter: this.list('powerMeter'),
      printer: this.list('printer'),
      workflow: this.list('workflow'),
      issue: this.list('issue'),
      update: this.list('update'),
    };
  }
}

let notes = new Map<string, string>();
const known = new Set<string>();
export async function readHome(lab: HomeLab, session: Session): Promise<Home> {
  const house = await readHouse(session, known);
  const home = new Home(lab, { ...house, notes });
  for (const id of home.feeds.keys()) known.add(id);
  await home.readNotes(session);
  const wanted = new Set([...notes.keys()].filter((key) => home.feeds.has(key.slice(0, key.indexOf(' ')))));
  notes = new Map([...notes].filter(([key]) => wanted.has(key)));
  return home;
}
