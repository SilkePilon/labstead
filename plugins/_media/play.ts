import { choice, defineKind, duration, type PluginWidget, percent, text, time } from '@labstead/sdk';

export const play = defineKind({
  id: 'play',
  name: 'Play',
  plural: 'Plays',
  what: 'Something that somebody watched or listened to',
  icon: 'history',
  group: 'Media',
  permission: ['requests', 'logs'],
  facts: ['user', 'at'],
  fields: {
    at: time({ label: 'Started' }),
    user: text({ optional: true }),
    type: choice(
      { movie: 'Movie', series: 'Series', music: 'Music', book: 'Book', live: 'Live TV', other: 'Other' },
      { optional: true },
    ),
    note: text({ optional: true, example: 'Season 1, episode 2' }),
    took: duration({ optional: true, label: 'Watched' }),
    progress: percent({ optional: true }),
    device: text({ optional: true }),
    method: choice({ direct: 'Direct play', transcoding: 'Transcoding' }, { optional: true }),
  },
});

export const playWidget: PluginWidget = {
  id: 'plays',
  what: 'What was watched and listened to last',
  title: 'Watch history',
  reads: 'play.at',
  shows: ['list'],
  sort: 'newest',
  size: 'large',
};
