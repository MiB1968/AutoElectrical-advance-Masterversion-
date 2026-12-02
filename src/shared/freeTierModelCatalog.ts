/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export interface FreeTierModelCandidateSpec {
  modelId: string;
  displayName: string;
  rpmLimit: number;
  rpdLimit: number;
  priority: number;
}

/**
 * Canonical free-tier Gemini models supported across the backend gateway,
 * voice router, QuotaManager, and automated technical scraper.
 * Non-free/paid models remain permanently blocked by PROHIBITED_PAID_MODEL_PATTERNS.
 */
export const DEFAULT_FREE_TIER_MODEL_ALLOWLIST_CANDIDATES: ReadonlyArray<FreeTierModelCandidateSpec> = [
  {
    modelId: 'gemini-2.5-flash',
    displayName: 'Gemini 2.5 Flash (Free Tier)',
    rpmLimit: 10,
    rpdLimit: 250,
    priority: 1,
  },
  {
    modelId: 'gemini-2.5-flash-lite',
    displayName: 'Gemini 2.5 Flash-Lite (Free Tier)',
    rpmLimit: 15,
    rpdLimit: 500,
    priority: 2,
  },
  {
    modelId: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash-Lite (Free Tier)',
    rpmLimit: 15,
    rpdLimit: 500,
    priority: 3,
  },
  {
    modelId: 'gemini-4-hydrogen',
    displayName: 'Gemini 4 Hydrogen (Free Tier)',
    rpmLimit: 8,
    rpdLimit: 200,
    priority: 4,
  },
  {
    modelId: 'gemini-3.1-flash-lite',
    displayName: 'Gemini 3.1 Flash-Lite (Free Tier)',
    rpmLimit: 12,
    rpdLimit: 400,
    priority: 5,
  },
  {
    modelId: 'gemini-2.0-flash',
    displayName: 'Gemini 2.0 Flash (Legacy Free Tier Fallback)',
    rpmLimit: 10,
    rpdLimit: 250,
    priority: 6,
  },
];

export const GEMINI_SDK_VOICE_PRIORITY_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.1-flash-lite',
] as const;

export const GEMINI_SDK_STANDARD_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-3.5-flash-lite',
] as const;

/**
 * Hard-coded prohibition patterns for paid/non-free APIs and models.
 * Admins cannot override this blocklist.
 */
export const PROHIBITED_PAID_MODEL_PATTERNS: readonly RegExp[] = [
  /^(?:gpt-|o[1-9]|chatgpt-|dall-e|whisper|text-embedding)/i,
  /^(?:claude-|anthropic)/i,
  /^gemini-omni-1\.2-flash$/i,
  /^gemini-nano-banana/i,
  /^gemini-.*-pro(?:$|[-.])/i,
  /^gemini-ultra/i,
  /^(?:veo-|imagen-)/i,
];

export function isProhibitedPaidModel(modelId: string): boolean {
  const clean = (modelId || '').trim().replace(/^models\//i, '');
  if (!clean) return true;
  return PROHIBITED_PAID_MODEL_PATTERNS.some((re) => re.test(clean));
}

export function getFreeTierModelCandidateSpec(
  modelId: string
): FreeTierModelCandidateSpec | undefined {
  const clean = (modelId || '').trim().replace(/^models\//i, '');
  return DEFAULT_FREE_TIER_MODEL_ALLOWLIST_CANDIDATES.find((c) => c.modelId === clean);
}

/**
 * Resolves the primary Gemini API key from environment variables,
 * supporting legacy GEMEMINI_API_KEY / GEMINIAPI_KEY aliases in one single location.
 */
export function resolvePrimaryGeminiApiKeyFromEnv(
  env: Record<string, string | undefined> = process.env
): string | null {
  const raw =
    env.GEMINI_API_KEY?.trim() ||
    env.GEMEMINI_API_KEY?.trim() ||
    env.GEMINIAPI_KEY?.trim();
  if (!raw || raw.length < 12 || /YOUR_|MY_GEMINI|PLACEHOLDER/i.test(raw)) {
    return null;
  }
  return raw;
}
