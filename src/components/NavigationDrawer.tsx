/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  BookOpen,
  Bot,
  CheckCircle2,
  CheckSquare,
  ChevronRight,
  ClipboardList,
  Cloud,
  Copy,
  Cpu,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Gauge,
  Globe,
  GraduationCap,
  HardDrive,
  HelpCircle,
  KeyRound,
  Layers,
  ListChecks,
  Lock,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Volume2,
  X,
  type LucideIcon,
} from 'lucide-react';

import { APP_ICON_SRC, APP_LOGO_SRC } from '../constants/branding';
import { useAuth } from '../context/AuthContext';
import { formatTrialCountdown, useTrialAccess, useTrialCountdown } from '../context/TrialAccessContext';
import type { PwaStateAndActions } from '../hooks/usePWA';
import type { BilingualLang } from '../types/aiAssistant';
import { persistBilingualLang } from '../utils/bilingualStorage';
import { LicenseStatusBadge } from './billing/LicenseStatusBadge';
import type { WorkspaceTab } from './workspace/workspaceTypes';
import type { LabTab } from './LabTopNav';
import type { LabDrawerIconName } from './icons/LabDrawerIcons';
import {
  RamtiModuleIcon,
  RamtiStudioVisualCard,
  RamtiVectorEmblem,
  type RamtiModuleIconName,
} from './icons/RamtiBrandAssets';

export interface DrawerNavTabItem {
  id: LabTab;
  label: string;
  icon: LucideIcon;
}

export interface DrawerActionItem {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  drawerIcon?: LabDrawerIconName;
  ramtiIcon?: RamtiModuleIconName;
  metaText?: string;
  tone?: 'default' | 'sky' | 'amber' | 'emerald' | 'rose';
  showChevron?: boolean;
  isActive?: boolean;
  onClick: () => void;
}

export interface SimulationSpeedOption {
  value: number;
  label: string;
}

const DEFAULT_SIMULATION_SPEEDS: readonly SimulationSpeedOption[] = [
  { value: 0.25, label: '0.25×' },
  { value: 0.5, label: '0.5×' },
  { value: 1, label: '1×' },
  { value: 2, label: '2×' },
  { value: 4, label: '4×' },
];

export interface NavigationDrawerProps {
  isOpen: boolean;
  onClose: (restoreFocus?: boolean) => void;
  drawerId: string;
  activeTab: LabTab;
  onSelectTab: (tab: LabTab) => void;
  navTabs: readonly DrawerNavTabItem[];
  simulationSpeed: number;
  simulationSpeedOptions?: readonly SimulationSpeedOption[];
  onChangeSimulationSpeed: (speed: number) => void;
  isSignedIn: boolean;
  onOpenCloudModal: () => void;
  onOpenDocsModal: () => void;
  onOpenWorkspaceModal: (tab: WorkspaceTab) => void;
  onOpenOfflineBot: () => void;
  onOpenGroundedSearch: () => void;
  onOpenIntroModal: () => void;
  onResetLab: () => void;
  onOpenLicenseModal?: () => void;
  onOpenPhysicalFaultModal?: () => void;
  onToggleAudioAlertsPanel?: () => void;
  activeAudioAlertCount?: number;
  onOpenGeminiStudio?: () => void;
  pwa?: PwaStateAndActions;
  onOpenPwaGuideModal?: () => void;
  onOpenVoiceMacroLibrary?: () => void;
  onOpenLookupDrawer?: () => void;
  isLookupDrawerOpen?: boolean;
  onOpenBatchPinTest?: () => void;
  batchSelectedPinCount?: number;
  onOpenCredentials?: () => void;
  bilingualLang?: BilingualLang;
  onChangeBilingualLang?: (lang: BilingualLang) => void;
  onOpenAcademyCurriculum?: () => void;
  onOpenSubscriptionModal?: () => void;
  onOpenAdminBillingModal?: () => void;
  onOpenSuperAdminModal?: () => void;
  isAdminUnlocked?: boolean;
  onOpenHelpDrawer?: () => void;
  onOpenScraperPlugins?: () => void;
}

const ICON_TONE_CLASSES: Record<NonNullable<DrawerActionItem['tone']>, string> = {
  default: 'text-[#AEB9C4] group-hover:text-[#B8C1CA]',
  sky: 'text-[#6D9FC4] group-hover:text-[#F0F0ED]',
  amber: 'text-[#B58A58] group-hover:text-[#F0F0ED]',
  emerald: 'text-[#4D9A78] group-hover:text-[#77BE9E]',
  rose: 'text-[#CF6464] group-hover:text-[#E59292]',
};

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B58A58] focus-visible:ring-offset-1 focus-visible:ring-offset-[#111820]';

const TAB_TO_RAMTI_ICON: Record<LabTab, RamtiModuleIconName> = {
  BENCH_LAB: 'home',
  WIRING_DIAGRAM: 'wiring_schematics',
  THREE_D_TWIN: 'dashboard',
  ECU_PINOUT: 'harness_ecu_pinouts',
  OSCILLOSCOPE: 'oscilloscope',
  PCB_SCANNER: 'pcb_scanners',
  REPAIR_GUIDE: 'help_support',
  KNOWLEDGE_CENTER: 'help_support',
  OBD_DIAGNOSTICS: 'diagnostics',
};

function DrawerActionButton({
  tool,
  onSelect,
}: {
  tool: DrawerActionItem;
  onSelect: () => void;
}) {
  const Icon = tool.icon;
  const toneClass = ICON_TONE_CLASSES[tool.tone ?? 'default'];

  return (
    <button
      type="button"
      title={tool.description}
      aria-pressed={tool.isActive !== undefined ? tool.isActive : undefined}
      onClick={onSelect}
      className={[
        'group flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13px] cursor-pointer',
        FOCUS_RING,
        tool.isActive ? 'hud-drawer-item-active font-semibold' : 'hud-drawer-item font-medium',
      ].join(' ')}
    >
      <span className="flex min-w-0 items-center gap-3.5">
        {tool.ramtiIcon ? (
          <RamtiModuleIcon
            name={tool.ramtiIcon}
            size={24}
            active={Boolean(tool.isActive)}
            className="transition-transform duration-150 group-hover:scale-105"
          />
        ) : (
          <Icon
            aria-hidden="true"
            size={24}
            strokeWidth={1.75}
            className={`h-6 w-6 shrink-0 transition-all duration-150 ${
              tool.isActive
                ? 'text-[#B58A58]'
                : toneClass
            }`}
          />
        )}
        <span className="truncate">{tool.label}</span>
      </span>
      <span className="flex shrink-0 items-center gap-1.5">
        {tool.metaText && (
          <span
            className={`font-mono text-[11px] font-semibold tabular-nums ${
              tool.tone === 'amber'
                ? 'text-[#D2A052]'
                : tool.tone === 'emerald'
                  ? 'text-[#4D9A78]'
                  : tool.tone === 'rose'
                    ? 'text-[#CF6464]'
                    : 'text-[#B8C1CA]'
            }`}
          >
            {tool.metaText}
          </span>
        )}
        {tool.showChevron && (
          <ChevronRight
            aria-hidden="true"
            className="h-4 w-4 shrink-0 text-[#8795A2] transition-transform group-hover:translate-x-0.5 group-hover:text-[#B58A58]"
          />
        )}
      </span>
    </button>
  );
}

export const NavigationDrawer: React.FC<NavigationDrawerProps> = ({
  isOpen,
  onClose,
  drawerId,
  activeTab,
  onSelectTab,
  navTabs,
  simulationSpeed,
  simulationSpeedOptions = DEFAULT_SIMULATION_SPEEDS,
  onChangeSimulationSpeed,
  isSignedIn,
  onOpenCloudModal,
  onOpenDocsModal,
  onOpenWorkspaceModal,
  onOpenOfflineBot,
  onOpenGroundedSearch,
  onOpenIntroModal,
  onResetLab,
  onOpenLicenseModal,
  onOpenPhysicalFaultModal,
  onToggleAudioAlertsPanel,
  activeAudioAlertCount = 0,
  onOpenGeminiStudio,
  pwa,
  onOpenPwaGuideModal,
  onOpenVoiceMacroLibrary,
  onOpenLookupDrawer,
  isLookupDrawerOpen = false,
  onOpenBatchPinTest,
  batchSelectedPinCount,
  onOpenCredentials,
  onOpenScraperPlugins,
  bilingualLang = 'TL',
  onChangeBilingualLang,
  onOpenAcademyCurriculum,
  onOpenSubscriptionModal,
  onOpenAdminBillingModal,
  onOpenSuperAdminModal,
  isAdminUnlocked = false,
  onOpenHelpDrawer,
}) => {
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const shouldReduceMotion = useReducedMotion();
  const [bannerFailed, setBannerFailed] = useState(false);
  const [emblemFailed, setEmblemFailed] = useState(false);
  const [copiedAuthDomain, setCopiedAuthDomain] = useState(false);
  const { accessMode, isSuperAdmin, lockBenchSession } = useTrialAccess();
  const remainingSeconds = useTrialCountdown();
  const {
    user: googleUser,
    isSigningIn,
    authError,
    authErrorDetails,
    clearAuthError,
    syncStatus,
    signInWithGoogle,
    signOutUser,
    retryCloudSync,
  } = useAuth();

  const diagnosticTools = useMemo<readonly DrawerActionItem[]>(
    () => [
      ...(onOpenLookupDrawer
        ? [
            {
              id: 'trouble-scenarios-lookup',
              label: 'Scenario Lookup',
              description: 'Open 2,080 PH Trouble Scenarios Lookup & Diagnostic Dossier drawer',
              icon: Database,
              drawerIcon: 'server-drawer' as LabDrawerIconName,
              ramtiIcon: 'scenario_lookup' as RamtiModuleIconName,
              metaText: '2,080',
              tone: 'sky' as const,
              isActive: isLookupDrawerOpen,
              onClick: onOpenLookupDrawer,
            },
          ]
        : []),
      ...(onOpenAcademyCurriculum
        ? [
            {
              id: 'academy-lab-curriculum',
              label: 'Academy Lab',
              description: 'University 3-Tier Curriculum Matrix & SHA-256 Exam PDF',
              icon: GraduationCap,
              ramtiIcon: 'academy_lab' as RamtiModuleIconName,
              metaText: '3 Tiers',
              tone: 'sky' as const,
              showChevron: true,
              onClick: onOpenAcademyCurriculum,
            },
          ]
        : []),
      ...(onOpenGeminiStudio
        ? [
            {
              id: 'gemini-studio',
              label: 'AI Diagnostic Studio',
              description: 'Diagnostic Chat, Audio Transcribe, Maps, Video & Diagram Studio',
              icon: Sparkles,
              ramtiIcon: 'ai_diagnostic_studio' as RamtiModuleIconName,
              tone: 'sky' as const,
              onClick: onOpenGeminiStudio,
            },
          ]
        : []),
      ...(onOpenBatchPinTest
        ? [
            {
              id: 'batch-pin-test',
              label: 'Batch Pin Test (Multimeter)',
              description:
                'Run bulk electrical continuity check on all selected ECU pins',
              icon: ListChecks,
              ramtiIcon: 'multimeter' as RamtiModuleIconName,
              metaText:
                batchSelectedPinCount !== undefined
                  ? `${batchSelectedPinCount} Pins`
                  : 'Check',
              tone: 'emerald' as const,
              showChevron: true,
              onClick: onOpenBatchPinTest,
            },
          ]
        : []),
      ...(onOpenPhysicalFaultModal
        ? [
            {
              id: 'physical-fault-isolation',
              label: 'Bench Fault Isolation',
              description: 'Enter physical multimeter readings for evidence-ranked ECU fault isolation',
              icon: Cpu,
              drawerIcon: 'trouble-drawer' as LabDrawerIconName,
              ramtiIcon: 'bench_fault_isolation' as RamtiModuleIconName,
              tone: 'amber' as const,
              onClick: onOpenPhysicalFaultModal,
            },
          ]
        : []),
      ...(onOpenVoiceMacroLibrary
        ? [
            {
              id: 'voice-macros',
              label: 'Macro Library',
              description: 'Record live bench actions and run sequential voice macros',
              icon: Layers,
              drawerIcon: 'tray-stack' as LabDrawerIconName,
              ramtiIcon: 'ecu_flashing' as RamtiModuleIconName,
              tone: 'amber' as const,
              onClick: onOpenVoiceMacroLibrary,
            },
          ]
        : []),
      {
        id: 'assistant',
        label: 'Offline Bot',
        description: 'Open the offline diagnostic assistant',
        icon: Bot,
        ramtiIcon: 'diagnostics',
        tone: 'amber',
        onClick: onOpenOfflineBot,
      },
      {
        id: 'search',
        label: 'Live OEM Search',
        description: 'Search OEM bulletins, service information, and pinouts',
        icon: Globe,
        ramtiIcon: 'power_supply',
        tone: 'emerald',
        onClick: onOpenGroundedSearch,
      },
      ...(onOpenScraperPlugins
        ? [
            {
              id: 'ecu-scraper-plugins',
              label: 'ECU Scraper Master Plugins',
              description:
                '7-category OEM extractor, bulk CSV URL queue, robots.txt guard, quarantine & ZIP export',
              icon: Database,
              ramtiIcon: 'file_manager' as RamtiModuleIconName,
              metaText: 'CSV/ZIP',
              tone: 'emerald' as const,
              showChevron: true,
              onClick: onOpenScraperPlugins,
            },
          ]
        : []),
    ],
    [
      batchSelectedPinCount,
      isLookupDrawerOpen,
      onOpenAcademyCurriculum,
      onOpenBatchPinTest,
      onOpenGeminiStudio,
      onOpenGroundedSearch,
      onOpenLookupDrawer,
      onOpenOfflineBot,
      onOpenPhysicalFaultModal,
      onOpenScraperPlugins,
      onOpenVoiceMacroLibrary,
    ],
  );

  const workspaceViewTools = useMemo<readonly DrawerActionItem[]>(
    () => [
      {
        id: 'workspaces',
        label: 'Saved Benches (Cloud)',
        description: 'Save or load Firebase Firestore & local IndexedDB bench sessions and logs',
        icon: Save,
        drawerIcon: 'archive',
        ramtiIcon: 'cloud_sync',
        tone: 'emerald',
        showChevron: true,
        onClick: onOpenCloudModal,
      },
      {
        id: 'reports',
        label: 'Google Docs & PDF',
        description: 'Publish live MNA ECU bench reports to Google Docs or Signed A4 PDF',
        icon: FileText,
        ramtiIcon: 'file_manager',
        tone: 'sky',
        showChevron: true,
        onClick: onOpenDocsModal,
      },
      {
        id: 'drive',
        label: 'Google Drive & Picker',
        description: 'Browse Drive, pick files with Google Picker, or sync bench JSON snapshots',
        icon: HardDrive,
        ramtiIcon: 'file_manager',
        tone: 'sky',
        showChevron: true,
        onClick: () => onOpenWorkspaceModal('DRIVE'),
      },
      {
        id: 'gmail',
        label: 'Gmail Dispatch',
        description: 'Read, compose, draft, or send live ECU diagnostic reports via Gmail',
        icon: Mail,
        ramtiIcon: 'notifications',
        tone: 'amber',
        showChevron: true,
        onClick: () => onOpenWorkspaceModal('GMAIL'),
      },
      {
        id: 'tasks',
        label: 'Google Tasks',
        description: 'Sync ECU DTC & fault isolation checklists directly with Google Tasks',
        icon: CheckSquare,
        ramtiIcon: 'diagnostics',
        tone: 'emerald',
        showChevron: true,
        onClick: () => onOpenWorkspaceModal('TASKS'),
      },
      {
        id: 'classroom',
        label: 'Google Classroom',
        description: 'Browse active courses and share ECU lab announcements or assignments',
        icon: GraduationCap,
        ramtiIcon: 'academy_lab',
        tone: 'emerald',
        showChevron: true,
        onClick: () => onOpenWorkspaceModal('CLASSROOM'),
      },
      {
        id: 'forms',
        label: 'Google Forms',
        description: 'Build ECU bench inspection forms, edit questions, and review submissions',
        icon: ClipboardList,
        ramtiIcon: 'diagnostics',
        tone: 'sky',
        showChevron: true,
        onClick: () => onOpenWorkspaceModal('FORMS'),
      },
      {
        id: 'sheets',
        label: 'Local Exports (.CSV/.JSON)',
        description: 'Offline CSV pinout matrices, JSON snapshots, TXT reports, and checklists',
        icon: FileSpreadsheet,
        ramtiIcon: 'file_manager',
        tone: 'default',
        showChevron: true,
        onClick: () => onOpenWorkspaceModal('LOCAL'),
      },
    ],
    [onOpenCloudModal, onOpenDocsModal, onOpenWorkspaceModal],
  );

  const configurationTools = useMemo<readonly DrawerActionItem[]>(
    () => [
      ...(onToggleAudioAlertsPanel
        ? [
            {
              id: 'circuit-audio-alerts',
              label: 'Audio Alerts',
              description: 'Configure acoustic alerts for short circuits and voltage drops',
              icon: Volume2,
              ramtiIcon: 'notifications' as RamtiModuleIconName,
              metaText: activeAudioAlertCount > 0 ? String(activeAudioAlertCount) : undefined,
              tone: (activeAudioAlertCount > 0 ? 'amber' : 'emerald') as 'amber' | 'emerald',
              onClick: onToggleAudioAlertsPanel,
            },
          ]
        : []),
      ...(onOpenLicenseModal
        ? [
            {
              id: 'license-manager',
              label: 'Trial PIN Access',
              description: 'Enter 8-digit Trial PIN or manage 3–6h trial sessions via Master Admin PIN',
              icon: KeyRound,
              ramtiIcon: 'security_settings' as RamtiModuleIconName,
              metaText:
                accessMode === 'TRIAL_ACTIVE'
                  ? formatTrialCountdown(remainingSeconds)
                  : accessMode === 'TRIAL_EXPIRED' || accessMode === 'TRIAL_REVOKED'
                    ? 'Expired'
                    : accessMode === 'ADMIN'
                      ? 'Admin'
                      : 'PIN',
              tone: (accessMode === 'TRIAL_ACTIVE'
                ? 'emerald'
                : accessMode === 'TRIAL_EXPIRED' || accessMode === 'TRIAL_REVOKED'
                  ? 'rose'
                  : 'amber') as 'emerald' | 'rose' | 'amber',
              showChevron: true,
              onClick: onOpenLicenseModal,
            },
          ]
        : []),
      {
        id: 'lock-bench-pin-gate',
        label: 'Lock Bench Lab',
        description: 'Return to the Introduction Login PIN Verification Landing Page',
        icon: Lock,
        ramtiIcon: 'security_settings' as RamtiModuleIconName,
        metaText: 'Exit',
        tone: 'rose' as const,
        onClick: lockBenchSession,
      },
      ...(pwa?.updateAvailable
        ? [
            {
              id: 'pwa-apply-update',
              label: 'Update App',
              description: 'A new version of AutoElectric Lab Pro is ready. Click to update now.',
              icon: RefreshCw,
              ramtiIcon: 'settings' as RamtiModuleIconName,
              tone: 'emerald' as const,
              metaText: 'Ready',
              onClick: () => pwa.applyUpdate(),
            },
          ]
        : []),
      ...(pwa?.isInstallable && !pwa.isInstalled
        ? [
            {
              id: 'pwa-install-app',
              label: 'Install App',
              description:
                'Install AutoElectric Lab Pro on your device for standalone offline-ready operation',
              icon: Download,
              ramtiIcon: 'settings' as RamtiModuleIconName,
              tone: 'amber' as const,
              metaText: 'PWA',
              onClick: () => {
                void pwa.promptInstall().then((outcome) => {
                  if (outcome === 'unavailable') {
                    onOpenPwaGuideModal?.();
                  }
                });
              },
            },
          ]
        : []),
      ...(onOpenPwaGuideModal
        ? [
            {
              id: 'pwa-install-guide',
              label: pwa?.isInstalled
                ? 'App Installed'
                : pwa?.isIOS
                  ? 'Install App (iOS)'
                  : 'PWA Install Guide',
              description: pwa?.isInstalled
                ? 'AutoElectric Lab Pro is running as an installed app. Open PWA status & update controls.'
                : 'Install AutoElectric Lab Pro on Android, Desktop, or iOS',
              icon: pwa?.isInstalled ? CheckCircle2 : pwa?.isIOS ? Smartphone : Download,
              ramtiIcon: 'settings' as RamtiModuleIconName,
              tone: 'emerald' as const,
              metaText: pwa?.isInstalled ? 'Installed' : undefined,
              showChevron: true,
              onClick: onOpenPwaGuideModal,
            },
          ]
        : []),
      ...(isSuperAdmin && onOpenSuperAdminModal
        ? [
            {
              id: 'super-admin-gmail-governance',
              label: 'Manage Gmail Admins',
              description: 'Super Admin exclusive: appoint or revoke Admins by Gmail account',
              icon: ShieldCheck,
              ramtiIcon: 'user_profile' as RamtiModuleIconName,
              metaText: 'Super Admin',
              tone: 'emerald' as const,
              showChevron: true,
              onClick: onOpenSuperAdminModal,
            },
          ]
        : []),
      ...(onOpenAdminBillingModal && isAdminUnlocked
        ? [
            {
              id: 'admin-pin-qr-manager',
              label: 'Admin PIN / QR',
              description: 'Master Admin Offline PIN Generator & E-Wallet QR Uploader',
              icon: KeyRound,
              ramtiIcon: 'user_profile' as RamtiModuleIconName,
              metaText: 'Admin',
              tone: 'amber' as const,
              showChevron: true,
              onClick: onOpenAdminBillingModal,
            },
          ]
        : []),
      ...(onOpenHelpDrawer
        ? [
            {
              id: 'help-quick-guides',
              label: bilingualLang === 'TL' ? 'Gabay at Tulong' : 'Help & Quick Guides',
              description: '5 interactive beginner-safe ECU bench guides (Taglish & English)',
              icon: BookOpen,
              ramtiIcon: 'help_support' as RamtiModuleIconName,
              tone: 'sky' as const,
              showChevron: true,
              onClick: onOpenHelpDrawer,
            },
          ]
        : []),
      {
        id: 'guide',
        label: 'Slide Walkthrough',
        description: 'Open technician visual slide walkthrough and credentials',
        icon: HelpCircle,
        ramtiIcon: 'help_support',
        tone: 'default',
        showChevron: true,
        onClick: onOpenIntroModal,
      },
      {
        id: 'reset',
        label: 'Reset Bench',
        description: 'Reset the bench to factory defaults',
        icon: RotateCcw,
        ramtiIcon: 'settings',
        tone: 'rose',
        onClick: onResetLab,
      },
    ],
    [
      activeAudioAlertCount,
      accessMode,
      bilingualLang,
      isAdminUnlocked,
      lockBenchSession,
      onOpenAdminBillingModal,
      onOpenHelpDrawer,
      onOpenIntroModal,
      onOpenLicenseModal,
      onOpenPwaGuideModal,
      onResetLab,
      onToggleAudioAlertsPanel,
      pwa,
      remainingSeconds,
    ],
  );

  useEffect(() => {
    if (!isOpen) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const frame = window.requestAnimationFrame(() => {
      closeButtonRef.current?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose(true);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.cancelAnimationFrame(frame);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (typeof document === 'undefined') {
    return null;
  }

  const backdropVariants = {
    closed: {
      opacity: 0,
      transition: shouldReduceMotion
        ? { duration: 0.01 }
        : { duration: 0.18, ease: [0.4, 0, 1, 1] as const },
    },
    open: {
      opacity: 1,
      transition: shouldReduceMotion
        ? { duration: 0.01 }
        : { duration: 0.22, ease: [0.22, 1, 0.36, 1] as const },
    },
  };

  const panelVariants = {
    closed: {
      x: '-100%',
      transition: shouldReduceMotion
        ? { duration: 0.01 }
        : { duration: 0.2, ease: [0.4, 0, 1, 1] as const },
    },
    open: {
      x: 0,
      transition: shouldReduceMotion
        ? { duration: 0.01 }
        : { duration: 0.26, ease: [0.22, 1, 0.36, 1] as const },
    },
  };

  const drawerListVariants = {
    closed: {
      opacity: 0,
      transition: shouldReduceMotion ? { duration: 0.01 } : { duration: 0.12 },
    },
    open: {
      opacity: 1,
      transition: shouldReduceMotion
        ? { duration: 0.01 }
        : {
            duration: 0.16,
            delayChildren: 0.08,
            staggerChildren: 0.055,
          },
    },
  };

  const drawerSectionVariants = {
    closed: {
      opacity: 0,
      x: shouldReduceMotion ? 0 : -10,
      transition: shouldReduceMotion ? { duration: 0.01 } : { duration: 0.12 },
    },
    open: {
      opacity: 1,
      x: 0,
      transition: shouldReduceMotion
        ? { duration: 0.01 }
        : {
            duration: 0.22,
            ease: [0.22, 1, 0.36, 1] as const,
            delayChildren: 0.02,
            staggerChildren: 0.032,
          },
    },
  };

  const drawerItemVariants = {
    closed: {
      opacity: 0,
      x: shouldReduceMotion ? 0 : -14,
      y: shouldReduceMotion ? 0 : 4,
      transition: shouldReduceMotion ? { duration: 0.01 } : { duration: 0.1 },
    },
    open: {
      opacity: 1,
      x: 0,
      y: 0,
      transition: shouldReduceMotion
        ? { duration: 0.01 }
        : {
            duration: 0.22,
            ease: [0.22, 1, 0.36, 1] as const,
          },
    },
  };

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="navigation-drawer-root"
          initial="closed"
          animate="open"
          exit="closed"
          className="fixed inset-0 z-[70] flex"
        >
          {/* Semi-Transparent Dark Background Overlay — Outside Click Closes Drawer */}
          <motion.div
            key="navigation-drawer-backdrop"
            aria-hidden="true"
            variants={backdropVariants}
            onClick={() => onClose(true)}
            className="fixed inset-0 bg-[#111820]/84 backdrop-blur-[3px] will-change-[opacity]"
          />

          {/* Left-Sliding Overlay Drawer Panel — 30px Glassmorphic Semi-Transparent Dark Motif */}
          <motion.aside
            key="navigation-drawer-panel"
            id={drawerId}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            variants={panelVariants}
            className="hud-drawer-surface relative z-10 flex h-[100dvh] w-[316px] sm:w-[338px] max-w-[90vw] flex-col pl-[env(safe-area-inset-left)] text-[#F0F0ED] backdrop-blur-[30px] bg-[#111820]/94 will-change-transform"
          >
            {/* Platinum & Champagne Top Edge Highlight */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[1.5px] bg-gradient-to-r from-[#B8C1CA]/35 via-[#B58A58]/75 to-transparent"
            />

            {/* Branded RAMTi AutoElectric Lab PRO Drawer Header */}
            <div className="relative shrink-0 overflow-hidden border-b border-[#384550] bg-[#18222C]/92 px-4 pb-4 pt-[max(0.875rem,env(safe-area-inset-top))]">
              {!bannerFailed && (
                <img
                  src={APP_LOGO_SRC}
                  alt=""
                  aria-hidden="true"
                  referrerPolicy="no-referrer"
                  onError={() => setBannerFailed(true)}
                  className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center opacity-20 mix-blend-screen select-none"
                />
              )}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#111820]/80 via-[#18222C]/88 to-[#111820]/96"
              />

              {/* Top Bar with Close Action */}
              <div className="relative z-10 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="relative flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[#B58A58]/55 bg-[#111820]">
                    {!emblemFailed ? (
                      <img
                        src={APP_ICON_SRC}
                        alt="RAMTi AutoElectric Lab PRO emblem"
                        referrerPolicy="no-referrer"
                        onError={() => setEmblemFailed(true)}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <Cpu className="h-4 w-4 text-[#B58A58]" aria-hidden="true" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-baseline gap-1 whitespace-nowrap leading-none">
                      <span className="font-body text-[14px] font-bold italic tracking-tight brand-wordmark-silver">
                        AutoElectric Lab
                      </span>
                      <span className="font-body text-[14px] font-bold italic tracking-tight brand-wordmark-amber">
                        PRO
                      </span>
                    </div>
                    <h2
                      id={titleId}
                      className="mt-0.5 font-hud text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#B8C1CA]"
                    >
                      RAMTi Modules &amp; Studios
                    </h2>
                  </div>
                </div>

                <button
                  ref={closeButtonRef}
                  type="button"
                  onClick={() => onClose(true)}
                  aria-label="Close navigation drawer"
                  className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#384550] bg-[#202B35]/95 text-[#F0F0ED] transition-colors hover:border-[#B58A58]/80 hover:bg-[#263440] hover:text-white cursor-pointer ${FOCUS_RING}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>

              {/* Centered Flat-Vector RAMTi Trademark Emblem & 3-Line Geometric Subtitle with Breathing Room */}
              <div className="relative z-10 mt-2.5 flex flex-col items-center justify-center border-t border-[#384550]/65 pt-2.5">
                <RamtiVectorEmblem
                  size={44}
                  variant="executive-platinum"
                  showWordmark
                  showSubtitle
                  compactSubtitle
                />
              </div>
            </div>

            {/* Scrollable Executive Graphite & Platinum Section Cards */}
            <motion.div
              variants={drawerListVariants}
              className="flex-1 overflow-y-auto overscroll-contain px-3.5 py-3.5 space-y-3"
            >
              {/* Section 0: SPECIALIZED STUDIOS (Visual Banner Cards) */}
              {(onOpenAcademyCurriculum || onOpenLookupDrawer || onOpenGeminiStudio) && (
                <motion.section
                  variants={drawerSectionVariants}
                  aria-label="Specialized Studios"
                  className="hud-drawer-section"
                >
                  <div className="mb-2 flex items-center justify-between border-b border-[#384550]/75 px-2 pb-1.5 pt-0.5">
                    <span className="font-hud text-[11.5px] font-bold uppercase tracking-[0.14em] text-[#B58A58]">
                      Specialized Studios
                    </span>
                    <span className="font-mono text-[10px] text-[#AEB9C4] uppercase">
                      RAMTi Suite
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {onOpenAcademyCurriculum && (
                      <RamtiStudioVisualCard
                        studio="academy_lab"
                        compact
                        onClick={() => {
                          onClose(false);
                          onOpenAcademyCurriculum();
                        }}
                      />
                    )}
                    {onOpenLookupDrawer && (
                      <RamtiStudioVisualCard
                        studio="scenario_lookup"
                        compact
                        isActive={isLookupDrawerOpen}
                        onClick={() => {
                          onClose(false);
                          onOpenLookupDrawer();
                        }}
                      />
                    )}
                    {onOpenGeminiStudio && (
                      <RamtiStudioVisualCard
                        studio="ai_diagnostic_studio"
                        compact
                        onClick={() => {
                          onClose(false);
                          onOpenGeminiStudio();
                        }}
                      />
                    )}
                  </div>
                </motion.section>
              )}

              {/* Section 1: DIAGNOSTIC TOOLS & HARDWARE LIBRARY */}
              {diagnosticTools.length > 0 && (
                <motion.section
                  variants={drawerSectionVariants}
                  aria-label="Diagnostic Tools"
                  className="hud-drawer-section"
                >
                  <div className="mb-1.5 flex items-center justify-between border-b border-[#384550]/75 px-2 pb-1.5 pt-0.5">
                    <span className="font-hud text-[11.5px] font-bold uppercase tracking-[0.14em] text-[#AEB9C4]">
                      Tool &amp; Hardware Library
                    </span>
                    <span className="font-mono text-[10px] text-[#8795A2] tabular-nums">
                      {diagnosticTools.length}
                    </span>
                  </div>
                  <div className="flex flex-col gap-1">
                    {diagnosticTools.map((tool) => (
                      <motion.div
                        key={tool.id}
                        variants={drawerItemVariants}
                        className="will-change-transform"
                      >
                        <DrawerActionButton
                          tool={tool}
                          onSelect={() => {
                            onClose(false);
                            tool.onClick();
                          }}
                        />
                      </motion.div>
                    ))}
                  </div>
                </motion.section>
              )}

              {/* Section 2: CORE NAVIGATION & WORKSPACE VIEWS */}
              <motion.section
                variants={drawerSectionVariants}
                aria-label="Workspace Views"
                className="hud-drawer-section"
              >
                <div className="mb-1.5 flex items-center justify-between border-b border-[#384550]/75 px-2 pb-1.5 pt-0.5">
                  <span className="font-hud text-[11.5px] font-bold uppercase tracking-[0.14em] text-[#AEB9C4]">
                    Core Navigation &amp; Views
                  </span>
                  <span className="font-mono text-[10.5px] font-semibold text-[#B58A58]">
                    Local Mode
                  </span>
                </div>
                <div className="flex flex-col gap-1">
                  {navTabs.map((tab) => {
                    const isActive = activeTab === tab.id;
                    const ramtiIconName = TAB_TO_RAMTI_ICON[tab.id];
                    return (
                      <motion.div
                        key={tab.id}
                        variants={drawerItemVariants}
                        className="will-change-transform"
                      >
                        <button
                          type="button"
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => {
                            onSelectTab(tab.id);
                            onClose(false);
                          }}
                          className={[
                            'group flex min-h-[48px] w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-[13px] cursor-pointer whitespace-nowrap',
                            FOCUS_RING,
                            isActive ? 'hud-drawer-item-active font-semibold' : 'hud-drawer-item font-medium',
                          ].join(' ')}
                        >
                          <span className="flex min-w-0 items-center gap-3.5">
                            <RamtiModuleIcon
                              name={ramtiIconName}
                              size={24}
                              active={isActive}
                              className="transition-transform duration-150 group-hover:scale-105"
                            />
                            <span className="truncate">{tab.label}</span>
                          </span>
                          {isActive && (
                            <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B58A58]">
                              Active
                            </span>
                          )}
                        </button>
                      </motion.div>
                    );
                  })}
                </div>

                {workspaceViewTools.length > 0 && (
                  <div className="my-2.5 border-t border-[#384550]/85 pt-2">
                    <div className="px-2 pb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#8795A2]">
                      Saved Sessions &amp; Exports
                    </div>
                    <div className="flex flex-col gap-1">
                      {workspaceViewTools.map((tool) => (
                        <motion.div
                          key={tool.id}
                          variants={drawerItemVariants}
                          className="will-change-transform"
                        >
                          <DrawerActionButton
                            tool={tool}
                            onSelect={() => {
                              onClose(false);
                              tool.onClick();
                            }}
                          />
                        </motion.div>
                      ))}
                    </div>
                  </div>
                )}
              </motion.section>

              {/* Section 3: CONFIGURATION */}
              <motion.section
                variants={drawerSectionVariants}
                aria-label="Configuration"
                className="hud-drawer-section"
              >
                <div className="mb-2 flex items-center justify-between border-b border-[#384550]/75 px-2 pb-1.5 pt-0.5">
                  <span className="font-hud text-[11.5px] font-bold uppercase tracking-[0.14em] text-[#AEB9C4]">
                    Configuration
                  </span>
                </div>

                {/* Simulation Speed Selector */}
                <motion.div
                  variants={drawerItemVariants}
                  className="mb-2 hw-lcd-well rounded-lg px-3 py-2.5 will-change-transform"
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="flex items-center gap-3 text-[12.5px] font-semibold text-[#F0F0ED]">
                      <Gauge
                        size={24}
                        strokeWidth={1.75}
                        className="h-6 w-6 text-[#B58A58] shrink-0"
                        aria-hidden="true"
                      />
                      Simulation Speed
                    </span>
                    <span className="font-mono text-[11px] font-bold text-[#B8C1CA] tabular-nums">
                      {simulationSpeed}×
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Simulation speed presets"
                    className="grid grid-cols-5 gap-1"
                  >
                    {simulationSpeedOptions.map((option) => {
                      const isSelected = simulationSpeed === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          aria-pressed={isSelected}
                          onClick={() => onChangeSimulationSpeed(option.value)}
                          className={[
                            'min-h-[34px] rounded-md border px-1 py-1 font-mono text-[10.5px] font-semibold tabular-nums transition-colors cursor-pointer',
                            FOCUS_RING,
                            isSelected
                              ? 'diag-tab-active border-[#B58A58]/85 text-[#F0F0ED]'
                              : 'border-[#384550] bg-[#18222C] text-[#AEB9C4] hover:border-[#B58A58]/55 hover:text-[#F0F0ED]',
                          ].join(' ')}
                        >
                          {option.label}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>

                {/* Language & License / Account Controls */}
                {(onChangeBilingualLang || onOpenSubscriptionModal) && (
                  <motion.div
                    variants={drawerItemVariants}
                    className="mb-2 hw-lcd-well rounded-lg px-3 py-2.5 space-y-2 will-change-transform"
                  >
                    {onChangeBilingualLang && (
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-[12px] font-semibold text-[#F0F0ED]">
                          <Globe className="w-4 h-4 text-[#B8C1CA]" aria-hidden="true" />
                          <span>{bilingualLang === 'TL' ? 'Wika ng Coach' : 'Coach Language'}</span>
                        </span>
                        <div className="inline-flex rounded-md border border-[#384550] bg-[#18222C] p-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              persistBilingualLang('TL');
                              onChangeBilingualLang('TL');
                            }}
                            aria-pressed={bilingualLang === 'TL'}
                            className={`px-2 py-0.5 rounded font-mono text-[10.5px] font-bold cursor-pointer ${
                              bilingualLang === 'TL'
                                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70'
                                : 'text-[#AEB9C4] hover:text-[#F0F0ED]'
                            }`}
                          >
                            TL
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              persistBilingualLang('EN');
                              onChangeBilingualLang('EN');
                            }}
                            aria-pressed={bilingualLang === 'EN'}
                            className={`px-2 py-0.5 rounded font-mono text-[10.5px] font-bold cursor-pointer ${
                              bilingualLang === 'EN'
                                ? 'bg-[#263440] text-[#F0F0ED] border border-[#B58A58]/70'
                                : 'text-[#AEB9C4] hover:text-[#F0F0ED]'
                            }`}
                          >
                            EN
                          </button>
                        </div>
                      </div>
                    )}

                    {onOpenSubscriptionModal && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#384550]/70">
                        <span className="font-mono text-[10.5px] text-[#AEB9C4]">
                          {bilingualLang === 'TL' ? 'Lisensya' : 'License'}
                        </span>
                        <LicenseStatusBadge
                          lang={bilingualLang}
                          onClick={() => {
                            onClose(false);
                            onOpenSubscriptionModal();
                          }}
                        />
                      </div>
                    )}
                  </motion.div>
                )}

                {/* Google Account & Firestore Cloud Sync Card */}
                <motion.div
                  variants={drawerItemVariants}
                  className="mb-2 hw-lcd-well rounded-lg px-3 py-2.5 space-y-2 will-change-transform"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-[12px] font-semibold text-[#F0F0ED] min-w-0">
                      <Cloud
                        className={`w-4 h-4 shrink-0 ${
                          googleUser
                            ? syncStatus.pendingCount > 0
                              ? 'text-[#D2A052]'
                              : 'text-[#4D9A78]'
                            : 'text-[#AEB9C4]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {googleUser
                          ? googleUser.displayName || googleUser.email || 'Cloud Account'
                          : 'Google Cloud Sync'}
                      </span>
                    </span>
                    {googleUser && (
                      <button
                        type="button"
                        onClick={() => void retryCloudSync()}
                        className={`inline-flex items-center gap-1 font-mono text-[10px] font-semibold cursor-pointer shrink-0 ${
                          syncStatus.state === 'ERROR'
                            ? 'text-[#CF6464] hover:text-[#F0F0ED]'
                            : syncStatus.pendingCount > 0
                              ? 'text-[#D2A052] hover:text-[#F0F0ED]'
                              : 'text-[#B8C1CA] hover:text-[#F0F0ED]'
                        }`}
                        title="Retry or verify Firestore Cloud Sync"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${
                            syncStatus.state === 'SYNCING' ? 'animate-spin' : ''
                          }`}
                        />
                        <span>
                          {syncStatus.state === 'ERROR'
                            ? `Retry (${syncStatus.pendingCount})`
                            : syncStatus.pendingCount > 0
                              ? `Sync (${syncStatus.pendingCount})`
                              : 'Synced'}
                        </span>
                      </button>
                    )}
                  </div>

                  {authError && (
                    <div
                      role="alert"
                      className="rounded-md border border-[#CF6464]/50 bg-[#2C181C] px-2.5 py-2 text-[11px] leading-snug text-[#F0CACA] space-y-2"
                    >
                      <p>{authError}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        {authErrorDetails?.code === 'auth/unauthorized-domain' &&
                          authErrorDetails.hostname && (
                            <button
                              type="button"
                              onClick={() => {
                                if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                                  void navigator.clipboard.writeText(authErrorDetails.hostname!);
                                  setCopiedAuthDomain(true);
                                  window.setTimeout(() => setCopiedAuthDomain(false), 2000);
                                }
                              }}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#CF6464]/50 bg-[#3B1E24] hover:bg-[#49252C] font-mono text-[10px] font-semibold text-[#F0F0ED] cursor-pointer whitespace-nowrap"
                            >
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              <span>{copiedAuthDomain ? 'Copied' : 'Copy Domain'}</span>
                            </button>
                          )}
                        {authErrorDetails?.code === 'auth/unauthorized-domain' &&
                          authErrorDetails.consoleAuthorizedDomainsUrl && (
                            <a
                              href={authErrorDetails.consoleAuthorizedDomainsUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#6D9FC4]/50 bg-[#18222C] hover:bg-[#263440] font-mono text-[10px] font-semibold text-[#6D9FC4] whitespace-nowrap"
                            >
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              <span>Firebase Settings</span>
                            </a>
                          )}
                        <button
                          type="button"
                          onClick={clearAuthError}
                          className="font-mono text-[10px] underline text-[#F0CACA] hover:text-white cursor-pointer"
                        >
                          Dismiss
                        </button>
                      </div>
                    </div>
                  )}

                  {googleUser && syncStatus.state === 'ERROR' && syncStatus.lastError && (
                    <div
                      role="alert"
                      className="rounded-md border border-[#D2A052]/50 bg-[#2A2318] px-2.5 py-2 text-[11px] leading-snug text-[#E8C98C] flex items-center justify-between gap-2"
                    >
                      <span className="min-w-0 truncate">{syncStatus.lastError}</span>
                      <button
                        type="button"
                        onClick={() => void retryCloudSync()}
                        className="font-mono text-[10px] font-semibold text-[#D2A052] underline shrink-0 cursor-pointer"
                      >
                        Retry
                      </button>
                    </div>
                  )}

                  {googleUser ? (
                    <button
                      type="button"
                      onClick={() => void signOutUser()}
                      className={`w-full inline-flex items-center justify-center gap-1.5 min-h-[34px] rounded-md border border-[#CF6464]/45 bg-[#2A171B]/80 hover:bg-[#3A1E24] font-mono text-[11px] font-semibold text-[#F0CACA] cursor-pointer ${FOCUS_RING}`}
                    >
                      <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Sign Out</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isSigningIn}
                      onClick={() => void signInWithGoogle()}
                      className={`w-full inline-flex items-center justify-center gap-1.5 min-h-[34px] rounded-md border border-[#B58A58]/55 bg-[#202B35] hover:bg-[#263440] font-mono text-[11px] font-bold text-[#F0F0ED] disabled:opacity-60 cursor-pointer ${FOCUS_RING}`}
                    >
                      <LogIn className="w-3.5 h-3.5 text-[#B58A58]" aria-hidden="true" />
                      <span>{isSigningIn ? 'Signing in...' : 'Google Sign-In'}</span>
                    </button>
                  )}
                </motion.div>

                {configurationTools.length > 0 && (
                  <div className="flex flex-col gap-1">
                    {configurationTools.map((tool) => (
                      <motion.div
                        key={tool.id}
                        variants={drawerItemVariants}
                        className="will-change-transform"
                      >
                        <DrawerActionButton
                          tool={tool}
                          onSelect={() => {
                            onClose(false);
                            tool.onClick();
                          }}
                        />
                      </motion.div>
                    ))}
                  </div>
                )}
              </motion.section>
            </motion.div>

            {/* Docked Bottom Official Credentials Footer */}
            {onOpenCredentials && (
              <motion.div
                variants={drawerItemVariants}
                className="shrink-0 border-t border-[#384550] bg-[#18222C]/98 px-3.5 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom))] will-change-transform"
              >
                <button
                  type="button"
                  onClick={() => {
                    onClose(false);
                    onOpenCredentials();
                  }}
                  aria-label="Open Official Credentials modal"
                  className={`hud-drawer-item group flex min-h-[50px] w-full items-center justify-between gap-2.5 rounded-xl !border-[#384550] bg-[#202B35]/95 px-3 py-2 text-left cursor-pointer ${FOCUS_RING}`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#B58A58]/45 bg-[#111820] text-[#B58A58] transition-all group-hover:border-[#B58A58]/80">
                      <ShieldCheck size={24} strokeWidth={1.75} className="h-6 w-6" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[12.5px] font-semibold text-[#F0F0ED] group-hover:text-white truncate">
                        Official Credentials
                      </div>
                      <div className="font-mono text-[10px] text-[#AEB9C4] truncate">
                        Ruben Llego · Elnombre Danong
                      </div>
                    </div>
                  </div>
                  <ChevronRight
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 text-[#8795A2] transition-transform group-hover:translate-x-0.5 group-hover:text-[#B58A58]"
                  />
                </button>
              </motion.div>
            )}
          </motion.aside>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
};
