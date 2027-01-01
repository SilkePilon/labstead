export interface PagePlan {
  id: string;
  name: string;
  icon: string;
  wants: string[];
  least?: number;
  first: string;
  large: string;
  more: string;
}

export const general = new Set(['needs', 'updates', 'uptime', 'jobs', 'restarts', 'logs', 'internet', 'assistant']);
export const fillers = 'updates uptime jobs internet';
export const plans: PagePlan[] = [
  {
    id: 'home',
    name: 'Home',
    icon: 'home',
    wants: [],
    first: 'cpu memory internet storage- temperature- nas- power-',
    large: 'apps+ needs+ visitors+ space+ climate+ top+ uptime+',
    more: 'updates streams dns lights uptime app-@busy*3 queue todos vpn requests cleanup public sign-ins threats tailnet jobs sync automations ups- cost- pods replicas failover certificates app-@busy*5',
  },
  {
    id: 'media',
    name: 'Media',
    icon: 'play',
    wants: ['stream', 'download', 'request', 'release', 'missing'],
    first: 'streams queue requests missing room- nas-',
    large: 'coming+ space+',
    more: 'app-@stream*2 app-@download*2 app-@release*3 app-@request vpn growth cleanup volume@large',
  },
  {
    id: 'house',
    name: 'Smart home',
    icon: 'lamp',
    wants: ['light', 'sensor', 'scene', 'camera', 'printer'],
    first: 'lights power lamp-@any*3',
    large: 'energy+ climate+',
    more: 'todos meals doors automations scenes cost- batteries- cameras printer ups- app-@light grid',
  },
  {
    id: 'sites',
    name: 'Sites',
    icon: 'globe',
    wants: ['site'],
    first: 'site@any*3 uptime',
    large: 'visitors+ sites+',
    more: 'countries pages public sign-ins threats certificates internet#traffic tailnet builds posts app-@route*2',
  },
  {
    id: 'machines',
    name: 'Machines',
    icon: 'server',
    wants: ['machine'],
    least: 2,
    first: 'machine@any*4 memory- temperature-',
    large: 'top+ machines+ uptime+',
    more: 'pods cpu#cores storage- reboot- failover devices disks internet#traffic ups- power- machine-@any*8 restarts logs',
  },
  {
    id: 'storage',
    name: 'Storage',
    icon: 'database',
    wants: ['volume', 'pool', 'disk', 'folder'],
    first: 'storage nas volume@large*2',
    large: 'space+ volumes+ disks+',
    more: 'cleanup growth replicas volume-@large*6 synced ssd-@any*4',
  },
  {
    id: 'git',
    name: 'Git',
    icon: 'branch',
    wants: ['build', 'change', 'gitops', 'pullRequest'],
    first: 'builds sync updates activity',
    large: 'changes+ agents+',
    more: 'automations app-@build*2 held quotas posts',
  },
];
