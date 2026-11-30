/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type {
  AutoScraperRotationStatus,
  ScraperJsonArchiveEntry,
} from '../types/scraperPlugin';
import {
  fetchAutoScraperRotationStatus,
  skipCuratedAutoScrapeTarget,
  triggerOneClickAutoScraper,
  type OneClickAutoScrapeResponse,
} from './scraperPluginClient';

export interface OneClickScraperState {
  isRunning: boolean;
  rotationStatus: AutoScraperRotationStatus | null;
  jsonArchives: ScraperJsonArchiveEntry[];
  lastResult: OneClickAutoScrapeResponse | null;
  lastError: string | null;
  dismissedBanner: boolean;
  lastCompletedNonce: number;
}

type Listener = (state: OneClickScraperState) => void;

let state: OneClickScraperState = {
  isRunning: false,
  rotationStatus: null,
  jsonArchives: [],
  lastResult: null,
  lastError: null,
  dismissedBanner: false,
  lastCompletedNonce: 0,
};

const listeners = new Set<Listener>();
let inFlightPromise: Promise<OneClickAutoScrapeResponse> | null = null;

function emit(): void {
  const snapshot: OneClickScraperState = { ...state };
  listeners.forEach((fn) => fn(snapshot));
}

export function getOneClickScraperState(): OneClickScraperState {
  return { ...state };
}

export function subscribeOneClickScraper(listener: Listener): () => void {
  listeners.add(listener);
  listener(getOneClickScraperState());
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshOneClickRotationStatus(): Promise<void> {
  try {
    const res = await fetchAutoScraperRotationStatus();
    state = {
      ...state,
      rotationStatus: res.rotationStatus,
      jsonArchives: res.jsonArchives,
    };
    emit();
  } catch {
    // Keep last known rotation snapshot on transient poll errors
  }
}

export async function skipOneClickTarget(): Promise<void> {
  if (state.isRunning) return;
  try {
    const updated = await skipCuratedAutoScrapeTarget();
    state = {
      ...state,
      rotationStatus: updated,
      lastError: null,
    };
    emit();
  } catch (err) {
    state = {
      ...state,
      lastError: err instanceof Error ? err.message : 'Unable to skip target.',
      dismissedBanner: false,
    };
    emit();
  }
}

export function dismissOneClickToolbarBanner(): void {
  state = {
    ...state,
    dismissedBanner: true,
  };
  emit();
}

export async function runOneClickAutoScrapeNow(options?: {
  overrideQuery?: string;
  maxSources?: number;
  autoQueueOemUrls?: boolean;
}): Promise<OneClickAutoScrapeResponse> {
  if (inFlightPromise) {
    return inFlightPromise;
  }

  state = {
    ...state,
    isRunning: true,
    lastError: null,
    dismissedBanner: false,
  };
  emit();

  inFlightPromise = triggerOneClickAutoScraper(options)
    .then((res) => {
      const nextArchives = [
        res.archive,
        ...state.jsonArchives.filter((a) => a.archive_id !== res.archive.archive_id),
      ].slice(0, 100);

      state = {
        ...state,
        isRunning: false,
        rotationStatus: res.rotationStatus,
        jsonArchives: nextArchives,
        lastResult: res,
        lastError: null,
        dismissedBanner: false,
        lastCompletedNonce: Date.now(),
      };
      emit();
      return res;
    })
    .catch((err) => {
      const message = err instanceof Error ? err.message : 'One-button automated scraping failed.';
      state = {
        ...state,
        isRunning: false,
        lastError: message,
        dismissedBanner: false,
      };
      emit();
      void refreshOneClickRotationStatus();
      throw err;
    })
    .finally(() => {
      inFlightPromise = null;
    });

  return inFlightPromise;
}
