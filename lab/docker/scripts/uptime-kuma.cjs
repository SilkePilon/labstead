const { io } = require('socket.io-client');
const { password, address } = JSON.parse(process.env.LAB_INPUT);
const socket = io('http://127.0.0.1:3001', { transports: ['websocket'] });
const ask = (event, ...args) =>
  new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error(`${event} got no answer`)), 20000);
    socket.emit(event, ...args, (reply) => {
      clearTimeout(timer);
      if (reply?.ok === false) fail(new Error(`${event}: ${reply.msg}`));
      else done(reply);
    });
  });

const monitors = [
  ['Jellyfin', 8096, '/health'],
  ['Sonarr', 8989, '/ping'],
  ['Radarr', 7878, '/ping'],
  ['Grafana', 3000, '/api/health'],
  ['Vaultwarden', 8222, '/alive'],
  ['Photos', 2283, '/'],
];

const needsSetup = () =>
  new Promise((done) => {
    const timer = setTimeout(() => done(false), 8000);
    socket.once('setup', () => {
      clearTimeout(timer);
      setTimeout(() => done(true), 1000);
    });
  });

async function addMonitors(known) {
  const ids = [];
  for (const [name, port, path] of monitors) {
    const same = known.find((monitor) => monitor.name === name);
    const added = same
      ? { monitorID: same.id }
      : await ask('add', {
          type: 'http',
          name,
          url: `http://${address}:${port}${path}`,
          method: 'GET',
          interval: 30,
          retryInterval: 30,
          resendInterval: 0,
          maxretries: 0,
          timeout: 10,
          maxredirects: 10,
          accepted_statuscodes: ['200-299'],
          notificationIDList: {},
          conditions: [],
          kafkaProducerBrokers: [],
          kafkaProducerSaslOptions: { mechanism: 'None' },
          rabbitmqNodes: [],
        });
    ids.push(added.monitorID);
  }
  return ids;
}

async function addStatusPage(ids) {
  await ask('addStatusPage', 'Home', 'home').catch(() => undefined);
  const config = {
    slug: 'home',
    title: 'Home',
    description: '',
    theme: 'auto',
    autoRefreshInterval: 300,
    showTags: false,
    showPoweredBy: false,
    showCertificateExpiry: false,
    showOnlyLastHeartbeat: false,
    footerText: '',
    customCSS: '',
    domainNameList: [],
    analyticsType: null,
    analyticsId: null,
    analyticsScriptUrl: null,
  };
  await ask('saveStatusPage', 'home', config, '/icon.svg', [{ name: 'Apps', monitorList: ids.map((id) => ({ id })) }]);
}

async function main() {
  if (await needsSetup()) await ask('setup', 'alex', password);
  const listed = new Promise((done) => socket.once('monitorList', done));
  await ask('login', { username: 'alex', password, token: '' });
  const ids = await addMonitors(Object.values(await listed));
  await addStatusPage(ids);
  const key = await ask('addAPIKey', { name: 'labstead', expires: null, active: true });
  console.log(JSON.stringify({ apiKey: key.key, statusPage: 'home' }));
}

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error.message);
    process.exit(1);
  },
);
