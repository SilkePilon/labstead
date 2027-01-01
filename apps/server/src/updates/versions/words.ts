const set = (text: string) => new Set(text.split(' '));

export const previews = set('a b c m ea rc cr alpha beta pre preview prerelease milestone');
export const movers = set(
  'latest stable release lts sts edge main master nightly dev devel develop development rolling current mainline canary testing unstable next beta alpha rc preview snapshot public',
);
export const systems = set(
  'alpine debian ubuntu ubu oraclelinux ol ubi el rocky rockylinux fedora centos photon wolfi windowsservercore ltsc nanoserver',
);
export const runtimes = set(
  'pg postgres postgresql php jdk jre java openjdk python py node nodejs cuda cu rocm mysql mariadb go golang ruby dotnet tomcat perl lua scala',
);
export const builds = set('ls r build rev revision p patch k3s rke2r hotfix');
export const archs = new Map([
  ['amd64', 'amd64'],
  ['x86_64', 'amd64'],
  ['x64', 'amd64'],
  ['arm64', 'arm64'],
  ['aarch64', 'arm64'],
  ['arm64v8', 'arm64'],
  ['arm', 'arm'],
  ['armhf', 'arm'],
  ['armv7', 'arm'],
  ['arm32v7', 'arm'],
  ['armv6', 'arm'],
  ['arm32v6', 'arm'],
  ['386', '386'],
  ['i386', '386'],
]);
