import type { Driver } from '../driver.ts';
import { apk } from './apk.ts';
import { brew, flatpak, snap } from './apps.ts';
import { apt } from './apt.ts';
import { bootc, rpmOstree } from './atomic.ts';
import { dnf } from './dnf.ts';
import { eeprom, fwupd } from './firmware.ts';
import { freebsdUpdate, pkg } from './freebsd.ts';
import { pacman } from './pacman.ts';
import { portage } from './portage.ts';
import { xbps } from './xbps.ts';
import { transactional, zypper } from './zypper.ts';

export const drivers: Driver[] = [
  apt,
  dnf,
  zypper,
  transactional,
  pacman,
  apk,
  xbps,
  portage,
  bootc,
  rpmOstree,
  pkg,
  freebsdUpdate,
  snap,
  flatpak,
  brew,
  fwupd,
  eeprom,
];
export const driverOf = (id: string): Driver | undefined => drivers.find((driver) => driver.id === id);
