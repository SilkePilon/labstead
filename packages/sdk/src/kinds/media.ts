import { bytes, choice, duration, flag, percent, rate, state, text, time } from '../fields.ts';
import { defineKind } from '../kind.ts';
import { pause, resume, stop } from './actions.ts';
import { approvalStates, jobStates } from './states.ts';

const sort = {
  movie: 'Movie',
  series: 'Series',
  music: 'Music',
  book: 'Book',
  audiobook: 'Audiobook',
  live: 'Live TV',
  other: 'Other',
} as const;

export const stream = defineKind({
  id: 'stream',
  name: 'Stream',
  plural: 'Streams',
  what: 'Something that somebody is watching or listening to now',
  icon: 'play',
  group: 'Media',
  permission: ['requests', 'logs'],
  facts: ['user', 'method', 'bandwidth'],
  same: { sure: ['session'] },
  brief: true,
  fields: {
    type: choice(sort, { optional: true }),
    user: text({ optional: true }),
    device: text({ optional: true }),
    screen: choice(
      {
        tv: 'TV',
        phone: 'Phone',
        tablet: 'Tablet',
        laptop: 'Laptop',
        web: 'Browser',
        speaker: 'Speaker',
        other: 'Other',
      },
      { optional: true, label: 'Device type' },
    ),
    paused: flag({ optional: true }),
    position: duration({ optional: true, of: 'length' }),
    length: duration({ optional: true }),
    quality: text({ optional: true, example: '4K' }),
    method: choice({ direct: 'Direct play', transcoding: 'Transcoding' }, { optional: true }),
    reason: text({ optional: true, what: 'Why it is transcoded' }),
    bandwidth: rate({ optional: true }),
    video: text({ optional: true, example: 'HEVC, HDR' }),
    audio: text({ optional: true, example: 'TrueHD 7.1' }),
    subtitles: text({ optional: true }),
    note: text({ optional: true, example: 'Season 1, episode 2' }),
    session: text({
      ...{ optional: true, hidden: true, example: '5beb18ca/12' },
      what: 'Id of the media server and of its session, for plugins that see the same stream',
    }),
  },
  actions: {
    stop: {
      ...stop('devices'),
      input: { message: text({ optional: true, what: 'Shown on the screen of the user' }) },
    },
  },
});

export const download = defineKind({
  id: 'download',
  name: 'Download',
  plural: 'Downloads',
  what: 'An item in the queue of a download client',
  icon: 'download',
  group: 'Media',
  permission: ['requests', 'logs'],
  state: 'state',
  facts: ['progress', 'speed', 'timeLeft'],
  fields: {
    state: state(
      { ...jobStates, stopped: ['Stopped', 'off'] },
      { what: 'Scheduled while it waits, stopped while it is paused' },
    ),
    type: choice(sort, { optional: true }),
    note: text({ optional: true, example: 'Episode 3' }),
    progress: percent(),
    size: bytes({ optional: true }),
    speed: rate({ optional: true }),
    timeLeft: duration({ optional: true }),
    addedAt: time({ optional: true }),
    problem: text({ optional: true, what: 'Set when it cannot continue without help', example: 'No seeders' }),
  },
  actions: {
    pause: pause('requests'),
    resume: resume('requests'),
    accept: {
      name: 'Confirm',
      what: 'Imports it although the match is uncertain',
      icon: 'check',
      permission: 'requests',
      busy: 'Importing…',
      done: 'Imported',
    },
    replace: {
      name: 'Find another',
      what: 'Removes it and searches again',
      icon: 'search',
      permission: 'requests',
      busy: 'Searching…',
      done: 'Replaced',
    },
    remove: {
      name: 'Remove',
      icon: 'trash',
      permission: 'requests',
      input: { files: flag({ default: false, label: 'Delete files' }) },
      confirm: 'Remove {name}?',
      busy: 'Removing…',
      done: 'Removed',
    },
  },
});

export const missing = defineKind({
  id: 'missing',
  name: 'Missing item',
  plural: 'Missing items',
  what: 'Something that is wanted but not in the library yet',
  icon: 'search',
  group: 'Media',
  facts: ['reason', 'releasedAt'],
  fields: {
    type: choice(sort),
    note: text({ optional: true }),
    reason: text({ optional: true, example: 'Only 720p available' }),
    releasedAt: time({ optional: true, label: 'Release', what: 'Can be in the future' }),
    searchedAt: time({ optional: true, label: 'Last search' }),
  },
  actions: {
    search: { name: 'Search again', icon: 'search', permission: 'requests', busy: 'Searching…', done: 'Searched' },
    accept: {
      name: 'Accept',
      what: 'Downloads the version that is available',
      icon: 'check',
      permission: 'requests',
      busy: 'Adding…',
      done: 'Queued',
    },
    skip: { name: 'Skip', icon: 'close', permission: 'requests', busy: 'Skipping…', done: 'Skipped' },
  },
});

export const release = defineKind({
  id: 'release',
  name: 'Upcoming release',
  plural: 'Upcoming releases',
  what: 'A movie, episode or album that comes out soon',
  icon: 'calendar',
  group: 'Media',
  facts: ['releasedAt', 'note'],
  fields: {
    type: choice(sort),
    note: text({ optional: true, example: 'Episode 2' }),
    releasedAt: time({ label: 'Release' }),
    allDay: flag({ optional: true, what: 'True when only the date is known' }),
    wanted: flag({ optional: true, label: 'Downloads automatically' }),
    available: flag({ optional: true, label: 'In the library' }),
  },
  actions: {
    want: { name: 'Download', icon: 'download', permission: 'requests', busy: 'Adding…', done: 'Added' },
    skip: { name: 'Skip', icon: 'close', permission: 'requests', busy: 'Skipping…', done: 'Skipped' },
  },
});

export const request = defineKind({
  id: 'request',
  name: 'Request',
  plural: 'Requests',
  what: 'Something a user asked for that needs approval',
  icon: 'people',
  group: 'Media',
  permission: ['requests', 'logs'],
  state: 'state',
  facts: ['user', 'requestedAt'],
  fields: {
    state: state(approvalStates),
    type: choice(sort, { optional: true }),
    user: text({ optional: true, label: 'Requested by' }),
    requestedAt: time({ optional: true }),
    size: bytes({ optional: true }),
    note: text({ optional: true }),
  },
  actions: {
    approve: { name: 'Approve', icon: 'check', permission: 'requests', busy: 'Approving…', done: 'Approved' },
    decline: {
      name: 'Decline',
      icon: 'close',
      permission: 'requests',
      input: { reason: text({ optional: true }) },
      busy: 'Declining…',
      done: 'Declined',
    },
  },
});
