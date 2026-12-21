/*
 * SPDX-License-Identifier: GPL-3.0-or-later
 * Copyright (C) 2026 Colaboradores de MeloDix
 */

import type * as CloudSyncModule from './cloudSync';
import type * as TogetherSyncModule from './togetherSync';

let cloudSyncPromise: Promise<typeof CloudSyncModule> | null = null;
let togetherSyncPromise: Promise<typeof TogetherSyncModule> | null = null;
let loadedTogetherSync: typeof TogetherSyncModule | null = null;

function loadCloudSync(): Promise<typeof CloudSyncModule> {
  if (!cloudSyncPromise) {
    cloudSyncPromise = import('./cloudSync');
  }
  return cloudSyncPromise;
}

function loadTogetherSync(): Promise<typeof TogetherSyncModule> {
  if (!togetherSyncPromise) {
    togetherSyncPromise = import('./togetherSync').then((mod) => {
      loadedTogetherSync = mod;
      return mod;
    });
  }
  return togetherSyncPromise;
}

export function getTogetherServerNowMs(roomId: string): number {
  return loadedTogetherSync ? loadedTogetherSync.getTogetherServerNowMs(roomId) : Date.now();
}

export async function ensureAndLoadUserCloudData(
  ...args: Parameters<typeof CloudSyncModule.ensureAndLoadUserCloudData>
): ReturnType<typeof CloudSyncModule.ensureAndLoadUserCloudData> {
  const mod = await loadCloudSync();
  return mod.ensureAndLoadUserCloudData(...args);
}

export async function loadFullDailyPlayLogs(
  ...args: Parameters<typeof CloudSyncModule.loadFullDailyPlayLogs>
): ReturnType<typeof CloudSyncModule.loadFullDailyPlayLogs> {
  const mod = await loadCloudSync();
  return mod.loadFullDailyPlayLogs(...args);
}

export async function syncFollowedArtistDelete(
  ...args: Parameters<typeof CloudSyncModule.syncFollowedArtistDelete>
): ReturnType<typeof CloudSyncModule.syncFollowedArtistDelete> {
  const mod = await loadCloudSync();
  return mod.syncFollowedArtistDelete(...args);
}

export async function syncFollowedArtistUpsert(
  ...args: Parameters<typeof CloudSyncModule.syncFollowedArtistUpsert>
): ReturnType<typeof CloudSyncModule.syncFollowedArtistUpsert> {
  const mod = await loadCloudSync();
  return mod.syncFollowedArtistUpsert(...args);
}

export async function syncDailyListeningEvents(
  ...args: Parameters<typeof CloudSyncModule.syncDailyListeningEvents>
): ReturnType<typeof CloudSyncModule.syncDailyListeningEvents> {
  const mod = await loadCloudSync();
  return mod.syncDailyListeningEvents(...args);
}

export async function syncPlaylistDelete(
  ...args: Parameters<typeof CloudSyncModule.syncPlaylistDelete>
): ReturnType<typeof CloudSyncModule.syncPlaylistDelete> {
  const mod = await loadCloudSync();
  return mod.syncPlaylistDelete(...args);
}

export async function syncPlaylistUpsert(
  ...args: Parameters<typeof CloudSyncModule.syncPlaylistUpsert>
): ReturnType<typeof CloudSyncModule.syncPlaylistUpsert> {
  const mod = await loadCloudSync();
  return mod.syncPlaylistUpsert(...args);
}

export async function syncSavedTrack(
  ...args: Parameters<typeof CloudSyncModule.syncSavedTrack>
): ReturnType<typeof CloudSyncModule.syncSavedTrack> {
  const mod = await loadCloudSync();
  return mod.syncSavedTrack(...args);
}

export async function syncUserPreferences(
  ...args: Parameters<typeof CloudSyncModule.syncUserPreferences>
): ReturnType<typeof CloudSyncModule.syncUserPreferences> {
  const mod = await loadCloudSync();
  return mod.syncUserPreferences(...args);
}

export async function publishFriendIdentity(
  ...args: Parameters<typeof TogetherSyncModule.publishFriendIdentity>
): ReturnType<typeof TogetherSyncModule.publishFriendIdentity> {
  const mod = await loadTogetherSync();
  return mod.publishFriendIdentity(...args);
}

export async function lookupUserForFriend(
  ...args: Parameters<typeof TogetherSyncModule.lookupUserForFriend>
): ReturnType<typeof TogetherSyncModule.lookupUserForFriend> {
  const mod = await loadTogetherSync();
  return mod.lookupUserForFriend(...args);
}

export async function sendFriendRequest(
  ...args: Parameters<typeof TogetherSyncModule.sendFriendRequest>
): ReturnType<typeof TogetherSyncModule.sendFriendRequest> {
  const mod = await loadTogetherSync();
  return mod.sendFriendRequest(...args);
}

export async function updateRoomPlaybackState(
  ...args: Parameters<typeof TogetherSyncModule.updateRoomPlaybackState>
): ReturnType<typeof TogetherSyncModule.updateRoomPlaybackState> {
  const mod = await loadTogetherSync();
  return mod.updateRoomPlaybackState(...args);
}

export function subscribeIncomingFriendRequests(
  ...args: Parameters<typeof TogetherSyncModule.subscribeIncomingFriendRequests>
): () => void {
  let cancelled = false;
  let realUnsub: (() => void) | null = null;
  void loadTogetherSync().then((mod) => {
    if (cancelled) return;
    realUnsub = mod.subscribeIncomingFriendRequests(...args);
  });
  return () => {
    cancelled = true;
    realUnsub?.();
  };
}

export function subscribeIncomingInvites(
  ...args: Parameters<typeof TogetherSyncModule.subscribeIncomingInvites>
): () => void {
  let cancelled = false;
  let realUnsub: (() => void) | null = null;
  void loadTogetherSync().then((mod) => {
    if (cancelled) return;
    realUnsub = mod.subscribeIncomingInvites(...args);
  });
  return () => {
    cancelled = true;
    realUnsub?.();
  };
}

export function subscribeRoomLive(
  ...args: Parameters<typeof TogetherSyncModule.subscribeRoomLive>
): () => void {
  let cancelled = false;
  let realUnsub: (() => void) | null = null;
  void loadTogetherSync().then((mod) => {
    if (cancelled) return;
    realUnsub = mod.subscribeRoomLive(...args);
  });
  return () => {
    cancelled = true;
    realUnsub?.();
  };
}
