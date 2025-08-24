import { google } from 'googleapis';
import { primaryLang } from './serverHelpers';

export function youtubeClient(googleAccessToken: string) {
  const oauth2 = new google.auth.OAuth2();
  oauth2.setCredentials({ access_token: googleAccessToken });
  return google.youtube({ version: 'v3', auth: oauth2 });
}

export async function createYouTubePlaylist(
  yt: ReturnType<typeof youtubeClient>,
  title: string,
  description: string
): Promise<string | null> {
  const res = await yt.playlists.insert({
    part: ['snippet', 'status'],
    requestBody: {
      snippet: { title, description },
      status: { privacyStatus: 'unlisted' },
    },
  });
  return res.data.id ?? null;
}

export async function searchYouTubeVideoIds(options: {
  youtube: ReturnType<typeof youtubeClient>;
  query: string;
  maxResults?: number;       // default 10
  regionCode?: string;       // ISO-3166-1 alpha-2 (e.g. US)
  relevanceLanguage?: string; // primary language like 'en', 'ru'
}): Promise<string[]> {
  const { youtube, query, maxResults = 10, regionCode, relevanceLanguage } = options;
  const res = await youtube.search.list({
    part: ['id'],
    q: query,
    type: ['video'],
    maxResults,
    videoCategoryId: '10', // Music
    regionCode,
    relevanceLanguage,
  });
  const ids = (res.data.items ?? []).map((i) => i.id?.videoId).filter(Boolean) as string[];
  return ids;
}

export async function addYouTubeVideos(options: {
  youtube: ReturnType<typeof youtubeClient>;
  playlistId: string;
  videoIds: string[];
}): Promise<void> {
  if (!options.videoIds.length) return;
  await Promise.all(
    options.videoIds.map((videoId) =>
      options.youtube.playlistItems.insert({
        part: ['snippet'],
        requestBody: {
          snippet: {
            playlistId: options.playlistId,
            resourceId: { kind: 'youtube#video', videoId },
          },
        },
      })
    )
  );
}

/** Pick a relevanceLanguage from a list of normalized language tags */
export function pickRelevanceLanguage(langs: string[]): string | undefined {
  const primary = langs.length ? primaryLang(langs[0]) : undefined;
  return primary || undefined;
}
