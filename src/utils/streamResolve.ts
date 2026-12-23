import type { Track } from '../types/music';

export interface ResolvedStreamPayload {
  ytVideoId?: string;
  altYtVideoIds?: string[];
  streamUrl?: string;
  streamUserAgent?: string;
  durationSec?: number;
  loudnessDb?: number;
  formatLabel?: string;
  sampleRateLabel?: string;
}

export function isHiddenDocument(): boolean {
  return typeof document !== 'undefined' && document.hidden;
}

export function isUnplayableSignedYtUrl(url?: string | null): boolean {
  return typeof url === 'string' && /googlevideo\.com/i.test(url);
}

export function stripUnplayableSignedYtUrl(track: Track, isNative: boolean): Track {
  if (isNative || !isUnplayableSignedYtUrl(track.streamUrl)) return track;
  return {
    ...track,
    streamUrl: undefined,
    streamUserAgent: undefined,
  };
}

export function buildDirectStreamResolveUrl(
  track: Pick<Track, 'title' | 'artist' | 'durationSec' | 'collaborators'>,
  opts: {
    prefer?: 'stream' | 'yt' | 'alt-yt';
    quality?: string;
    bitrate?: number;
    force?: boolean;
    codec?: string;
  } = {},
): string {
  const params = new URLSearchParams({
    title: track.title,
    artist: track.artist,
  });
  if (opts.prefer) params.set('prefer', opts.prefer);
  if (opts.quality) params.set('quality', opts.quality);
  if (typeof opts.bitrate === 'number' && Number.isFinite(opts.bitrate) && opts.bitrate > 0) {
    params.set('bitrate', String(Math.round(opts.bitrate)));
  }
  if (opts.force) params.set('force', '1');
  if (opts.codec) params.set('codec', opts.codec);
  if (track.durationSec > 45) {
    params.set('duration', String(Math.round(track.durationSec)));
  }
  if (track.collaborators && track.collaborators.length > 0) {
    params.set('collab', track.collaborators.join(','));
  }
  return `/api/music/resolve?${params.toString()}`;
}

export function mergeResolvedStreamPatch(
  track: Track,
  data: ResolvedStreamPayload,
  streamUrlOverride?: string,
): { patch: Partial<Track>; patched: Track } {
  const resolvedUrl = streamUrlOverride ?? data.streamUrl;
  const patch: Partial<Track> = {
    ytVideoId: data.ytVideoId ?? track.ytVideoId,
    ...(data.altYtVideoIds && data.altYtVideoIds.length > 0
      ? { altYtVideoIds: data.altYtVideoIds }
      : {}),
    ...(resolvedUrl ? { streamUrl: resolvedUrl } : {}),
    ...(data.streamUserAgent || track.streamUserAgent
      ? { streamUserAgent: data.streamUserAgent ?? track.streamUserAgent }
      : {}),
    durationSec:
      data.durationSec && data.durationSec > 45
        ? data.durationSec
        : track.durationSec,
    ...(typeof data.loudnessDb === 'number' && Number.isFinite(data.loudnessDb)
      ? { loudnessDb: data.loudnessDb }
      : {}),
    formatLabel: data.formatLabel ?? track.formatLabel,
    sampleRateLabel: data.sampleRateLabel ?? track.sampleRateLabel,
  };
  return {
    patch,
    patched: { ...track, ...patch },
  };
}
