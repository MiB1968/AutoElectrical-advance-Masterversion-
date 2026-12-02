/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

export const APP_BRAND_NAME = 'EC BENCH CLUB REMASTERED EXECUTIVE EDITION';
export const RAMTI_TRADEMARK_WORDMARK = 'RAMTi';
export const RAMTI_SUBTITLE_LINES = [
  'Ruben AutoMotive',
  'Modern Technology',
  'Innovation',
] as const;
export const RAMTI_SUBTITLE_INLINE =
  'Ruben AutoMotive · Modern Technology · Innovation';

// EC Bench Club Remastered Executive Edition Official Visual Assets
export const APP_RAMTI_CREST_SRC = '/assets/images/ramti_remastered_crest.webp';
export const APP_LOGO_SRC = '/assets/images/ramti_remastered_crest.webp';
export const APP_ICON_SRC = '/assets/images/ramti_remastered_crest.webp';
export const APP_EXECUTIVE_ICON_SVG_SRC = '/app-icon-executive.svg';
export const APP_OFFICIAL_EMBLEM_SRC = '/assets/images/ramti_remastered_crest.webp';
export const APP_INDUSTRIAL_BACKDROP_SRC = '/assets/images/ramti_remastered_workshop_banner.webp';
export const APP_BRANDING_GUIDE_SRC = '/assets/images/ramti_remastered_crest.webp';
export const APP_MODULE_ICONS_SHEET_SRC = '/assets/images/ramti_remastered_workshop_banner.webp';
export const APP_ACADEMY_BANNER_SRC = '/assets/images/ramti_remastered_workshop_banner.webp';
export const APP_STUDIO_CARDS_SHEET_SRC = '/assets/images/ramti_remastered_workshop_banner.webp';

// Main Workshop & Cover Photo Assets
export const APP_HERO_BANNER_SRC = '/assets/images/ramti_remastered_hero_banner.jpg';
export const APP_LEGACY_LOGO_SRC = '/assets/images/ramti_remastered_crest.webp';
export const APP_LEGACY_ICON_SRC = '/assets/images/ramti_remastered_crest.webp';

export interface CreatorCredentialEntry {
  id: string;
  roleTitle: string;
  name: string;
  subtitle: string;
  bio: string;
  email?: string;
  accent: 'cyan' | 'amber';
}

export const CREATOR_CREDENTIALS = {
  organization:
    'RAMTi / RMATi — Ruben AutoMotive Modern Technology Innovation',
  shortOrg: 'RAMTi Verified Architecture',
  architectureSummary:
    'Modified Nodal Analysis (MNA) Solver · OEM ECU Twin · ISO 11898 CAN · SAE J1979 OBD-II',
  leaders: [
    {
      id: 'ruben-llego',
      roleTitle: 'Lead Systems Architect',
      name: 'Ruben Llego',
      subtitle: 'Owner & Head Developer',
      bio: 'Architected the Modified Nodal Analysis (MNA) circuit solver matrix, ECU pinout diagnostic engine, D3 harness topology, and real-time bench telemetry framework.',
      email: 'rubenllego12@gmail.com',
      accent: 'cyan',
    },
    {
      id: 'elnombre-danong',
      roleTitle: 'VIP Investor & Co-Owner',
      name: 'Elnombre Danong',
      subtitle: 'Executive Co-Owner & Strategic Backer',
      bio: 'Foundational early strategic investor driving EV diagnostic capability, dedicated physical hardware lab tooling expansion, and global workshop scale.',
      accent: 'amber',
    },
  ] as readonly CreatorCredentialEntry[],
} as const;

export const VERIFIED_OWNER_EMAILS = [
  'rubenllego12@gmail.com',
] as const;

export const EXECUTIVE_SUPER_ADMIN_EMAILS = [
  'rubenllego12@gmail.com',
  'rubenlleg12@gmail.com',
] as const;

export function isVerifiedOwnerEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (VERIFIED_OWNER_EMAILS as readonly string[]).includes(normalized);
}

export function isVerifiedSuperAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (EXECUTIVE_SUPER_ADMIN_EMAILS as readonly string[]).includes(normalized);
}

