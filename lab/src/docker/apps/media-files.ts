import { engine, inside } from '../host.ts';
import { readLabFile } from './context.ts';

const ffmpeg = '/usr/lib/jellyfin-ffmpeg/ffmpeg';
const source = '/cache/lab-source.mkv';

export type Title = { title: string; year: number; seconds: number; episodes?: number };
export const readTitles = (): Promise<{ movies: Title[]; series: Title[] }> => readLabFile('media.json');

const fileName = (title: string) => title.replaceAll(':', ' -');

export async function makeMediaFiles(): Promise<void> {
  const { movies, series } = await readTitles();
  const files = movies
    .filter((movie) => movie.seconds > 0)
    .map((movie) => {
      const name = `${fileName(movie.title)} (${movie.year})`;
      return { path: `/media/movies/${name}/${name} Bluray-720p.mkv`, seconds: movie.seconds };
    });
  for (const show of series) {
    for (let episode = 1; episode <= (show.episodes ?? 0); episode++) {
      const name = `${show.title} - S01E0${episode} - WEBDL-720p.mkv`;
      files.push({ path: `/media/series/${show.title} (${show.year})/Season 01/${name}`, seconds: show.seconds });
    }
  }
  const script = [
    'set -e',
    'mkdir -p /media/downloads /media/movies /media/series',
    `[ -e ${source} ] || ${ffmpeg} -v error -f lavfi -i testsrc2=s=1280x720:r=2 -f lavfi -i sine=r=22050 -t 900 -c:v libx264 -preset ultrafast -crf 35 -c:a aac -b:a 32k ${source}`,
    ...files.map(({ path, seconds }) => {
      const folder = path.slice(0, path.lastIndexOf('/'));
      return `[ -e "${path}" ] || { mkdir -p "${folder}"; ${ffmpeg} -v error -i ${source} -c copy -t ${seconds} "${path}"; }`;
    }),
  ].join('\n');
  await engine(['exec', '-i', 'jellyfin', 'sh'], { input: script });
  await inside(['chown', '-R', '1000:1000', '/srv/media']);
}
