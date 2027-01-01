import { inMock, onMock } from './lab.ts';
import type { UpdatesSite } from './site.ts';

export const nameOf = (name: string) => `labstead-updates-${name}`;
const folderOf = (name: string) => `/opt/stacks/${nameOf(name)}`;

export interface Service {
  image: string;
  more?: string;
}
export const stack = async (name: string, services: Record<string, Service>, end = '') => {
  const body = Object.entries(services).map(
    ([service, { image, more = '' }]) =>
      `  ${service}:\n    image: ${image} # installed by hand\n    container_name: ${nameOf(service)}\n    restart: unless-stopped\n${more}`,
  );
  await inMock(
    `mkdir -p ${folderOf(name)} && cat > ${folderOf(name)}/compose.yaml`,
    `# ${name} of this home\nservices:\n${body.join('')}${end}`,
  );
  await inMock(`docker compose -f ${folderOf(name)}/compose.yaml up -d --pull always --quiet-pull 2>&1`);
};
export const fileOf = (name: string) => inMock(`cat ${folderOf(name)}/compose.yaml`);
export const running = async (service: string) =>
  onMock('inspect', '-f', '{{.Config.Image}} {{.State.Running}}', nameOf(service));
export const clear = async (...names: string[]) => {
  for (const name of names) {
    const own = `--filter label=com.docker.compose.project=${nameOf(name)}`;
    await inMock(
      `docker ps -aq ${own} | xargs -r docker rm -f -v; docker volume ls -q ${own} | xargs -r docker volume rm; docker network ls -q ${own} | xargs -r docker network rm; rm -rf ${folderOf(name)}`,
    );
  }
};
export const appOf = (site: UpdatesSite, service: string) =>
  site.until(`app of ${service}`, () => {
    const part = site.view.list('items:part').find(({ name }) => name === nameOf(service));
    return part?.app as string | undefined;
  });
