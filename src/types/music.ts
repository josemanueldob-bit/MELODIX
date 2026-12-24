/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

export type RepeatMode = 'off' | 'all' | 'one';

export type NavView =
  | { type: 'home' }
  | { type: 'explore' }
  | { type: 'library' }
  | { type: 'favorites' }
  | { type: 'downloads' }
  | { type: 'lyrics' }
  | { type: 'stats' }
  | { type: 'wrapped' }
  | { type: 'equalizer' }
  | { type: 'settings' }
  | { type: 'about' }
  | { type: 'portal' }
  | { type: 'artist'; artistId?: string; artistName: string }
  | {
      type: 'album';
      albumId: string;
      albumTitle: string;
      artistName: string;
      artistId?: string;
      coverUrl?: string;
      year?: string;
      typeLabel?: string;
    }
  | { type: 'playlist'; playlistId: string }
  | { type: 'smartPlaylist'; smartId: 'most_played' | 'recently_added' }
  | { type: 'together'; initialTab?: 'listen' | 'playlists'; roomId?: string; playlistId?: string }
  | { type: 'tv' };

export type LyricsAlign = 'right' | 'center' | 'left';
export type LyricsFontSize = 'normal' | 'large' | 'cinema';
export type StartupView = 'home' | 'explore' | 'library';
export type PreferredSource = 'all' | 'ytmusic' | 'audius';
export type AccentTheme = 'purple' | 'blue' | 'green' | 'rose' | 'pink' | 'glass';
export type AppLanguage = 'es' | 'en';
export type SeasonTheme = 'auto' | 'summer' | 'autumn' | 'winter' | 'off';
export type QueueVarietyMode = 'favorites' | 'balanced' | 'discover';
export type DiscoveryMoodId = 'auto' | 'chill' | 'energy' | 'focus' | 'party' | 'night';
export type Top100CountryCode =
  | 'es'
  | 'mx'
  | 'ar'
  | 'co'
  | 'cl'
  | 'pe'
  | 'us'
  | 'br'
  | 'gb'
  | 'fr'
  | 'it'
  | 'de'
  | 'pt'
  | 'jp'
  | 'kr';

export interface DailyMixCard {
  id: string;
  title: string;
  subtitle: string;
  badge: string;
  gradientClass: string;
  mood: DiscoveryMoodId;
  tracks: Track[];
}

export interface FollowedReleaseItem {
  id: string;
  browseId: string;
  artistName: string;
  artistBrowseId?: string;
  avatarUrl?: string;
  title: string;
  releaseDate: string;
  typeLabel: string;
  coverUrl?: string;
}

export interface AppPreferences {
  autoOpenLyricsOnPlay: boolean;
  lyricsAdaptiveColor: boolean;
  lyricsAlign: LyricsAlign;
  lyricsFontSize: LyricsFontSize;
  lyricsShowTimestamps: boolean;
  defaultStartupView: StartupView;
  trackListeningStats: boolean;
  reducedMotion: boolean;
  preferredSource: PreferredSource;
  showSpectrumVisualizer: boolean;
  crossfadeVisualGlow: boolean;
  compactCards: boolean;
  accentTheme: AccentTheme;
  language: AppLanguage;
  seasonOverride?: SeasonTheme;
}

export type StatsRange = 'today' | '7d' | '30d' | '90d' | '12m' | 'all';

export interface ListeningEvent {
  id: string;
  trackId: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  coverUrl?: string;
  durationSec: number;
  listenedSec: number;
  dateKey: string;
  hour: number;
  playedAtMs: number;
}

export interface SynthComposition {
  bpm: number;
  chords: number[][]; // 4 bars of MIDI note arrays
  melody: (number | null)[]; // 16-step MIDI notes
  bass: (number | null)[]; // 16-step MIDI notes
  leadWave: OscillatorType;
  padWave: OscillatorType;
  cutoffHz: number;
  hasKick: boolean;
  hasHat: boolean;
  hasSnare: boolean;
}

export interface Track {
  id: string;
  canonicalId?: string;
  trackNumber?: number;
  title: string;
  artist: string;
  collaborators?: string[];
  artistBrowseId?: string;
  album: string;
  genre: string;
  durationSec: number;
  year: number;
  releaseDate?: string;
  originallySingle?: boolean;
  singleReleaseDate?: string;
  singleTitle?: string;
  coverUrl?: string;
  sourceType: 'synth' | 'local' | 'stream';
  objectUrl?: string;
  streamUrl?: string;
  streamUserAgent?: string;
  ytVideoId?: string;
  altYtVideoIds?: string[];
  scTrackId?: string;
  saavnId?: string;
  audiusId?: string;
  streamProvider?: 'YouTube Music' | 'JioSaavn' | 'Audius';
  loudnessDb?: number;
  isPreview?: boolean;
  formatLabel: string;
  sampleRateLabel: string;
  composition?: SynthComposition;
}

export interface ArtistSummary {
  browseId: string;
  name: string;
  subtitle: string;
  avatarUrl?: string;
}

export interface FollowedArtist {
  id: string;
  browseId?: string;
  name: string;
  avatarUrl?: string;
  subtitle?: string;
  followedAtMs: number;
}

export interface ArtistAlbum {
  browseId: string;
  title: string;
  year: string;
  releaseDate?: string;
  typeLabel: string;
  trackCount?: number;
  isStandaloneSingle?: boolean;
  coverUrl?: string;
}

export interface ArtistProfile {
  browseId: string;
  name: string;
  category?: string;
  country?: string;
  regionGroup?: string;
  genres?: string[];
  description?: string;
  monthlyListeners?: string;
  subscribers?: string;
  bannerUrl?: string;
  avatarUrl?: string;
  isSpanishCatalog?: boolean;
  isLatinCatalog?: boolean;
  slug?: string;
  releaseCount?: number;
  uniqueTrackCount?: number;
  topTracks: Track[];
  albums: ArtistAlbum[];
  singles: ArtistAlbum[];
  collaborationTracks?: Track[];
  relatedArtists: ArtistSummary[];
}

export type SpanishCategory = 'Urbano y Rap' | 'Pop' | 'Rock' | 'Flamenco';

export interface SpanishCatalogArtistSummary {
  slug: string;
  name: string;
  category: SpanishCategory;
  featured: boolean;
  avatarUrl: string;
  releaseCount: number;
  albumCount: number;
  epCount: number;
  singleCount: number;
  uniqueTrackCount: number;
  latestYear: number;
}

export interface SpanishCatalogResponse {
  generatedAt: string;
  artistCount: number;
  totalReleases: number;
  totalUniqueTracks: number;
  artists: SpanishCatalogArtistSummary[];
}

export interface LatinCatalogArtistSummary {
  slug: string;
  name: string;
  country: string;
  regionGroup: string;
  primaryGenre: string;
  genres: string[];
  featured: boolean;
  avatarUrl: string;
  hydrated: boolean;
  releaseCount: number;
  albumCount: number;
  epCount: number;
  singleCount: number;
  uniqueTrackCount: number;
  latestYear: number;
}

export interface LatinCatalogOverviewResponse {
  generatedAt: string;
  artistCount: number;
  hydratedArtistCount: number;
  totalReleases: number;
  totalUniqueTracks: number;
  countries: string[];
  genres: string[];
  artists: LatinCatalogArtistSummary[];
}

export interface LatinCollaborationItem {
  track: Track;
  primaryArtist: string;
  primaryArtistSlug: string;
  country: string;
  releaseType: 'Álbum' | 'EP' | 'Single';
}

export interface Playlist {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  coverUrl?: string;
  createdAt: number;
}

export type EqPresetId = 'flat' | 'electronic' | 'acoustic' | 'deep_bass' | 'vocal' | 'custom';

export interface EqBand {
  frequency: number;
  label: string;
  gainDb: number; // -12 to +12
}

export interface EqPreset {
  id: EqPresetId;
  name: string;
  gains: [number, number, number, number, number];
}

export interface PersistedLibraryState {
  favoriteIds: string[];
  playlists: Playlist[];
  volume: number;
  eqPreset: EqPresetId;
  eqGains: [number, number, number, number, number];
  savedStreamTracks?: Track[];
  followedArtists?: FollowedArtist[];
}

export interface LyricWord {
  timeSec: number;
  endSec: number;
  text: string;
}

export interface LyricLine {
  timeSec: number;
  endSec?: number;
  text: string;
  words?: LyricWord[];
  hasWordTiming?: boolean;
}

export interface LyricsPayload {
  found: boolean;
  instrumental: boolean;
  syncedLyrics: string | null;
  plainLyrics: string | null;
  matchedTrack?: string;
  matchedArtist?: string;
  matchedDurationSec?: number | null;
  source?: string;
  error?: string;
}

export interface FriendDirectoryProfile {
  uid: string;
  displayName: string;
  photoUrl?: string;
  friendCode: string;
}

export interface FriendRequestRecord {
  id: string;
  fromUid: string;
  fromName: string;
  fromPhotoUrl?: string;
  toUid: string;
  toName: string;
  toPhotoUrl?: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAtMs: number;
}

export interface FriendshipRecord {
  id: string;
  uid1: string;
  uid2: string;
  friendUid: string;
  friendName: string;
  friendPhotoUrl?: string;
  createdAtMs: number;
}

export interface TogetherInviteRecord {
  id: string;
  kind: 'room' | 'playlist';
  targetId: string;
  targetTitle: string;
  fromUid: string;
  fromName: string;
  fromPhotoUrl?: string;
  toUid: string;
  role: 'participant' | 'editor' | 'viewer';
  status: 'pending' | 'accepted' | 'declined';
  createdAtMs: number;
}

export type SharedPlaylistRole = 'owner' | 'editor' | 'viewer';

export interface SharedPlaylistMember {
  uid: string;
  displayName: string;
  photoUrl?: string;
  role: SharedPlaylistRole;
  joinedAtMs: number;
}

export interface SharedPlaylistTrack {
  id: string;
  trackId: string;
  track: Track;
  orderIndex: number;
  addedByUid: string;
  addedByName: string;
  addedByPhotoUrl?: string;
  addedAtMs: number;
}

export interface SharedPlaylistRecord {
  id: string;
  name: string;
  description: string;
  ownerId: string;
  ownerName: string;
  ownerPhotoUrl?: string;
  memberUids: string[];
  allowMemberReorder: boolean;
  allowMemberDelete: boolean;
  allowMemberInvite: boolean;
  trackCount: number;
  coverUrl?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type RoomPlaybackPermission = 'host_only' | 'everyone';
export type RoomQueuePermission = 'host_only' | 'everyone' | 'suggest_only';

export interface TogetherQueueItem {
  id: string;
  trackId: string;
  track: Track;
  status: 'queued' | 'suggested';
  orderIndex: number;
  addedByUid: string;
  addedByName: string;
  addedByPhotoUrl?: string;
  createdAtMs: number;
}

export interface TogetherParticipant {
  uid: string;
  displayName: string;
  photoUrl?: string;
  role: 'host' | 'guest';
  isOnline: boolean;
  lastSeenMs: number;
}

export interface TogetherReaction {
  id: string;
  uid: string;
  displayName: string;
  emoji: string;
  createdAtMs: number;
}

export interface TogetherRoomRecord {
  id: string;
  name: string;
  ownerId: string;
  ownerName: string;
  ownerPhotoUrl?: string;
  memberUids: string[];
  sourcePlaylistId?: string;
  sourcePlaylistName?: string;
  playbackPermission: RoomPlaybackPermission;
  queuePermission: RoomQueuePermission;
  isActive: boolean;
  currentTrack: Track | null;
  isPlaying: boolean;
  positionSec: number;
  syncTimestampMs: number;
  updatedByUid?: string;
  createdAtMs: number;
  updatedAtMs: number;
}
