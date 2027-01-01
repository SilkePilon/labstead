import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { bb, inspect, onHost } from './host.ts';
import { openLive } from './stage.ts';

const account = process.env.DOCKER_LAB_REGISTRY;
const image = 'localhost:39500/private/tool:1';

describe.skipIf(!process.env.DOCKER_LAB || !account)('an image that needs a login', () => {
  let stage: Awaited<ReturnType<typeof openLive>>;
  beforeAll(async () => {
    await onHost(`mkdir -p /opt/labstead-login && echo '${account}' > /opt/labstead-login/users; certs=/etc/docker/certs.d/localhost:39500; mkdir -p $certs
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=localhost -addext subjectAltName=DNS:localhost -keyout /opt/labstead-login/key.pem -out /opt/labstead-login/cert.pem 2>/dev/null; cp /opt/labstead-login/cert.pem $certs/ca.crt
docker run -d --pull never --name labstead-login-registry --network host -v /opt/labstead-login:/auth -e REGISTRY_HTTP_ADDR=127.0.0.1:39500 -e REGISTRY_HTTP_DEBUG_ADDR=127.0.0.1:39501 -e REGISTRY_HTTP_TLS_CERTIFICATE=/auth/cert.pem -e REGISTRY_HTTP_TLS_KEY=/auth/key.pem -e REGISTRY_AUTH=htpasswd -e REGISTRY_AUTH_HTPASSWD_REALM=x -e REGISTRY_AUTH_HTPASSWD_PATH=/auth/users registry:3.1.5
docker run -d --name labstead-login-app --stop-signal KILL ${bb}:1.38 sleep 1000
for try in 1 2 3 4 5 6 7 8; do echo lab | docker login -u alex --password-stdin localhost:39500 && break; sleep 1; done
docker tag ${bb}:1.37 ${image}; docker push -q ${image}; docker rmi ${image}`);
    stage = await openLive();
    const { error } = await stage.collect('containers');
    if (error) throw error;
  }, 60_000);
  afterAll(async () => {
    await onHost(
      `docker rm -fv labstead-login-app labstead-login-registry; docker logout localhost:39500; docker rmi ${image}; rm -rf /opt/labstead-login /etc/docker/certs.d/localhost:39500; true`,
    );
    await stage?.close();
  }, 30_000);

  test('is downloaded with the login of the machine', async () => {
    const item = stage.one('part', 'labstead-login-app');
    await stage.call(['setup', 'apply'], [{ item, change: { image }, files: [] }], { timeoutMs: 60_000 });
    expect((await inspect('labstead-login-app')).Config.Image).toBe(image);
  }, 70_000);
});
