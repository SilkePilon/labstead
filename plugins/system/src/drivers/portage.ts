import { type Driver, part, rowsOf } from '../driver.ts';

export const portage: Driver = {
  id: 'portage',
  name: 'packages',
  type: 'packages',
  find: 'has emerge && [ -d /var/db/pkg ]',
  stamp: '/var/db/pkg /var/db/repos/gentoo/metadata/timestamp.chk',
  list: `
echo; echo =updates
nice -n 19 emerge --pretend --update --deep --newuse --color n --nospinner @world
echo =end`,
  read(text) {
    const packages = rowsOf(part(text, 'updates')).flatMap((line) => {
      const [, flags = '', name, available, installed] =
        /^\[ebuild\s+([^\]]*)\]\s+([\w+.-]+\/[\w+-]+?)-(\d\S*?)(?:::\S+)?(?:\s+\[([^\]:]+)[^\]]*\])?(?:\s|$)/.exec(
          line,
        ) ?? [];
      return name && /U/.test(flags) ? [{ name, installed, available: available! }] : [];
    });
    return { packages };
  },
  docs: 'https://wiki.gentoo.org/wiki/Upgrading_Gentoo',
};
