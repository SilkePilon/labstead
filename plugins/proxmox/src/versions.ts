function rank(character: string | undefined): number {
  if (character === undefined) return 0;
  if (character === '~') return -1;
  return /[a-z]/i.test(character) ? character.charCodeAt(0) : character.charCodeAt(0) + 256;
}

function compareText(a: string, b: string): number {
  for (let index = 0; index < Math.max(a.length, b.length); index++) {
    const difference = rank(a[index]) - rank(b[index]);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function compareVersions(a: string, b: string): number {
  const left = a.match(/\d+|\D+/g) ?? [];
  const right = b.match(/\d+|\D+/g) ?? [];
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const [one = '', two = ''] = [left[index], right[index]];
    const numbers = /^\d*$/.test(one) && /^\d*$/.test(two);
    const difference = numbers ? Number(one) - Number(two) : compareText(one, two);
    if (difference !== 0) return difference;
  }
  return 0;
}

export function newestKernel(packages: { Package: string; OldVersion?: string; CurrentState?: string }[]) {
  const releases = packages
    .filter(({ OldVersion, CurrentState }) => OldVersion && CurrentState !== 'ConfigFiles')
    .map(({ Package }) => /^(?:proxmox|pve)-kernel-(\d+\.\d+\.\d+-\d+-pve)(?:-signed)?$/.exec(Package)?.[1])
    .filter((release) => release !== undefined);
  return releases.sort(compareVersions).at(-1);
}
