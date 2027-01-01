import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { startContainer } from './container.ts';
import { lab, wanted } from './lab.ts';
import { MemoryTrust, take, useHost } from './setup.ts';

interface Message {
  topic: string;
  text: string;
  retained: boolean;
}

const file = `FROM public.ecr.aws/docker/library/alpine:3.25
RUN apk add -q mosquitto net-snmp openssl
RUN openssl req -x509 -newkey rsa:2048 -nodes -days 3 -subj /CN=broker -keyout /etc/key.pem -out /etc/cert.pem && chmod 644 /etc/key.pem
RUN mosquitto_passwd -b -c /etc/passwords alex secret-word && chmod 644 /etc/passwords
RUN printf 'allow_anonymous false\\npassword_file /etc/passwords\\nlistener 1883\\naccept_protocol_versions 5\\nlistener 8883\\ncertfile /etc/cert.pem\\nkeyfile /etc/key.pem\\n' > /etc/broker.conf
RUN printf 'rocommunity lab\\nsysName rack\\nsysLocation shelf\\n' > /etc/snmp/snmpd.conf
RUN printf 'createUser alex SHA-256 "auth-word-1" AES "priv-word-1"\\nrouser alex priv\\n' >> /etc/snmp/snmpd.conf
CMD snmpd -C -c /etc/snmp/snmpd.conf udp:161 && exec mosquitto -c /etc/broker.conf`;

describe.runIf(wanted)('MQTT and SNMP', () => {
  let machine: Awaited<ReturnType<typeof startContainer>>;
  const ports = { plain: 0, secure: 0, snmp: 0 };

  beforeAll(async () => {
    machine = await startContainer('broker', file, '1883', ['-p', '127.0.0.1::8883', '-p', '127.0.0.1::161/udp']);
    ports.plain = machine.port;
    ports.secure = await machine.mapped('8883');
    ports.snmp = await machine.mapped('161/udp');
    await machine.exec('until nc -z 127.0.0.1 1883 && nc -z 127.0.0.1 8883; do sleep 0.1; done');
  }, 50_000);
  afterAll(() => machine?.stop());

  const broker = (address: string, fields: object = {}, trust = new MemoryTrust()) =>
    useHost({ link: { via: 'mqtt', address, fields: { user: 'alex', password: 'secret-word', ...fields } }, trust });

  async function talk({ call }: ReturnType<typeof useHost>, topic: string) {
    await call('mqtt.publish', [`${topic}/kept`, { on: true }, { retain: true }]);
    const stream = await call('mqtt.subscribe', [[`${topic}/#`]]);
    await call('mqtt.publish', [`${topic}/now`, 'hello', {}]);
    const seen = await take<Message>(stream, 2);
    await call('mqtt.publish', [`${topic}/kept`, '', { retain: true }]);
    return seen;
  }
  const expected = (topic: string) => [
    { topic: `${topic}/kept`, text: '{"on":true}', retained: true },
    { topic: `${topic}/now`, text: 'hello', retained: false },
  ];

  test('talks 3.1.1, TLS and falls back to 5', async () => {
    const trust = new MemoryTrust();
    expect(
      await talk(
        broker(lab.docker.api.tcp.replace(/^tcp:\/\/(.*):\d+$/, 'mqtt://$1:21883'), {
          password: lab.docker.secrets.MQTT_PASSWORD,
        }),
        'host-a',
      ),
    ).toEqual(expected('host-a'));
    expect(await talk(broker(`mqtts://127.0.0.1:${ports.secure}`, {}, trust), 'host-b')).toEqual(expected('host-b'));
    expect([...trust.seen.values()]).toMatchObject([{ kind: 'certificate', subject: 'broker' }]);
    expect(await talk(broker(`127.0.0.1:${ports.plain}`), 'host-c')).toEqual(expected('host-c'));
  });

  test('explains a wrong password and a closed port', async () => {
    const wrong = broker(`127.0.0.1:${ports.plain}`, { password: 'wrong' });
    await expect(wrong.call('mqtt.subscribe', [['#']])).rejects.toMatchObject({ code: 'login' });
    await expect(broker('127.0.0.1:1').call('mqtt.publish', ['a', 'b', {}])).rejects.toMatchObject({ code: 'refused' });
  });

  const name = '1.3.6.1.2.1.1.5.0';
  test.each([
    ['1', { version: '1', community: 'lab' }],
    ['2c', { community: 'lab' }],
    ['3', { user: 'alex', authPassword: 'auth-word-1', authProtocol: 'SHA-256', privacyPassword: 'priv-word-1' }],
  ])('reads SNMP version %s', async (_version, fields) => {
    const { call } = useHost({
      link: { via: 'snmp', address: `127.0.0.1:${ports.snmp}`, fields: fields as Record<string, string> },
    });
    expect(await call('snmp.get', [[`.${name}`, '1.3.6.1.2.1.1.3.0', '1.3.6.1.2.1.99.9.0']])).toEqual({
      [`.${name}`]: 'rack',
      '1.3.6.1.2.1.1.3.0': expect.any(Number),
      '1.3.6.1.2.1.99.9.0': null,
    });
    const system = (await call('snmp.walk', ['1.3.6.1.2.1.1'])) as Record<string, unknown>;
    expect(system['1.3.6.1.2.1.1.6.0']).toBe('shelf');
    const cards = (await call('snmp.walk', ['1.3.6.1.2.1.2.2.1'])) as Record<string, unknown>;
    expect(Object.values(cards)).toContainEqual(expect.stringMatching(/^([0-9a-f]{2}:){5}[0-9a-f]{2}$/));
  });

  test('explains a wrong user', async () => {
    const fields = { user: 'nobody', authPassword: 'auth-word-1', privacyPassword: 'priv-word-1' };
    const { call } = useHost({ link: { via: 'snmp', address: `127.0.0.1:${ports.snmp}`, fields } });
    await expect(call('snmp.get', [[name]])).rejects.toMatchObject({ code: 'login' });
  });
});
