/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Send,
  Bot,
  WifiOff,
  Sparkles,
  BookOpen,
  Cpu,
  Layers,
  Activity,
  Database,
  ArrowRight,
  RotateCcw,
  Mic,
  Volume2,
  VolumeX,
  Zap,
  ShieldCheck,
  ShieldAlert,
} from 'lucide-react';
import {
  AssistantCitation,
  LiveBenchContext,
  OfflineDiagnosticChatbot,
} from '../services/offlineChatbotEngine';
import { SavedBenchSession, SavedDiagnosticLog } from '../services/benchStorageService';
import {
  authorizeVoiceMacroSteps,
  evaluateVoiceCommandSafetyAndRisk,
  offlineVoiceAssistant,
  VoiceAssistantState,
  VoiceCommandLogSource,
  VoiceResultMetadata,
} from '../services/offlineVoiceService';
import { getBenchAuthorizationAuditLog } from '../services/benchActionAuthorizationSystem';
import { getKnowledgeCenterStats, subscribeVerifiedKnowledgeUpdates } from '../services/ai/localKnowledgeDB';
import { KnowledgeCenterPanel } from './ai/KnowledgeCenterPanel';
import { LocalAiStatusBadge } from './ai/LocalAiStatusBadge';
import { loadPersistedBilingualLang } from './ai/AiWorkbenchControlBar';
import { EcuPin, FaultType, MultimeterState } from '../types/ecu';
import {
  executeMacroSequence,
  parseAndExecuteVoiceCommand,
  LabTab,
  VoiceCommandActions,
} from '../utils/voiceCommandParser';
import { voiceMacroService } from '../services/voiceMacroService';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  citations?: AssistantCitation[];
  suggestedPrompts?: string[];
  timestamp: number;
}

type ModalActiveSection = 'ASSISTANT_BRIDGE' | 'KNOWLEDGE_CENTER' | 'SAFETY_AUDIT';

interface OfflineAssistantModalProps {
  isOpen: boolean;
  onClose: () => void;
  liveContext: LiveBenchContext;
  savedLogs: SavedDiagnosticLog[];
  savedSessions: SavedBenchSession[];
  initialPrompt?: string | null;
  onClearInitialPrompt?: () => void;
  pins: EcuPin[];
  onSetVoltage: (volts: number) => void;
  onResetLab: () => void;
  onAttachProbeToPin: (pinId: string, label: string) => void;
  onAttachBlackProbeToPin?: (pinId: string, label: string) => void;
  onChangeMultimeter?: React.Dispatch<React.SetStateAction<MultimeterState>>;
  onAddWire?: (sourcePinId: string, targetPinId: string, color?: string, label?: string) => void;
  onToggleCutWire?: (wireId: string) => void;
  onDeleteWire?: (wireId: string) => void;
  onAddFault?: (pinId: string, faultType: FaultType, description: string) => void;
  onClearAllFaults?: () => void;
  onSetPowerSupplyOutput: (enabled: boolean) => void;
  onNavigateTab: (tab: LabTab, pinId?: string) => void;
}

const STARTER_PROMPTS = [
  'Connect pin 5 to ground',
  'Set multimeter to 20 volts',
  'Attach black probe to ground',
  'Set voltage to 12 volts',
  'Attach probe to pin 7',
  'Diagnose my current bench',
  'Open oscilloscope',
  'How to test CAN Bus 60 Ohm?',
];

export const OfflineAssistantModal: React.FC<OfflineAssistantModalProps> = ({
  isOpen,
  onClose,
  liveContext,
  savedLogs,
  savedSessions,
  initialPrompt,
  onClearInitialPrompt,
  pins,
  onSetVoltage,
  onResetLab,
  onAttachProbeToPin,
  onAttachBlackProbeToPin,
  onChangeMultimeter,
  onAddWire,
  onToggleCutWire,
  onDeleteWire,
  onAddFault,
  onClearAllFaults,
  onSetPowerSupplyOutput,
  onNavigateTab,
}) => {
  const [input, setInput] = useState('');
  const [activeSection, setActiveSection] = useState<ModalActiveSection>('ASSISTANT_BRIDGE');
  const [knowledgeStats, setKnowledgeStats] = useState({
    totalRecords: 0,
    approvedCount: 0,
    awaitingReviewCount: 0,
    conflictCount: 0,
    rejectedCount: 0,
    syncedCloudCount: 0,
    totalReuseHits: 0,
  });
  const [auditCount, setAuditCount] = useState(0);

  const scrollEndRef = useRef<HTMLDivElement>(null);

  const botEngine = useMemo(
    () => new OfflineDiagnosticChatbot(savedLogs, savedSessions),
    [savedLogs, savedSessions]
  );

  const [voiceState, setVoiceState] = useState<VoiceAssistantState>(() =>
    offlineVoiceAssistant.getState()
  );

  const refreshKnowledgeAndAudit = useCallback(async () => {
    const stats = await getKnowledgeCenterStats();
    setKnowledgeStats(stats);
    setAuditCount(getBenchAuthorizationAuditLog().length);
  }, []);

  useEffect(() => {
    const unsub = offlineVoiceAssistant.subscribe((s) => setVoiceState(s));
    const unsubDb = subscribeVerifiedKnowledgeUpdates(() => {
      void refreshKnowledgeAndAudit();
    });
    return () => {
      unsub();
      unsubDb();
      offlineVoiceAssistant.stopSpeaking();
      offlineVoiceAssistant.stopListening();
    };
  }, [refreshKnowledgeAndAudit]);

  useEffect(() => {
    if (isOpen) {
      void refreshKnowledgeAndAudit();
    }
  }, [isOpen, activeSection, refreshKnowledgeAndAudit]);

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `Offline Diagnostic, Knowledge Center & Centralized Safety Bridge ready.\n\nSpeak or type commands like:\n• **"Attach black probe to ground"**\n• **"Set multimeter to 20 volts"**\n• **"Set voltage to 12 volts"** (requires safety confirmation)\n• **"Open oscilloscope"**\n\nI have indexed all **${botEngine.indexedCount} knowledge records** from AutoElectric Lab Pro.`,
      suggestedPrompts: STARTER_PROMPTS.slice(0, 4),
      timestamp: Date.now(),
    },
  ]);

  const MAX_CHAT_MESSAGES = 60;

  useEffect(() => {
    if (isOpen && initialPrompt && initialPrompt.trim()) {
      const trimmed = initialPrompt.trim();
      sendQuery(trimmed, true);
      onClearInitialPrompt?.();
    }
  }, [isOpen, initialPrompt, onClearInitialPrompt]);

  useEffect(() => {
    if (isOpen && activeSection === 'ASSISTANT_BRIDGE') {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, activeSection]);

  if (!isOpen) return null;

  const buildVoiceActions = (): VoiceCommandActions => ({
    setVoltage: onSetVoltage,
    resetLab: onResetLab,
    attachProbeToPin: onAttachProbeToPin,
    attachBlackProbeToPin: onAttachBlackProbeToPin,
    swapProbes: () =>
      onChangeMultimeter?.((prev) => ({
        ...prev,
        redProbe: prev.blackProbe,
        blackProbe: prev.redProbe,
      })),
    disconnectProbes: () =>
      onChangeMultimeter?.((prev) => ({
        ...prev,
        redProbe: { attachedToPinId: null, attachedLabel: 'Unconnected' },
        blackProbe: { attachedToPinId: null, attachedLabel: 'Unconnected' },
      })),
    setMultimeterState: onChangeMultimeter
      ? (updates) =>
          onChangeMultimeter((prev) => ({
            ...prev,
            ...(updates.mode !== undefined ? { mode: updates.mode } : {}),
            ...(updates.isPowered !== undefined ? { isPowered: updates.isPowered } : {}),
            ...(updates.rangeAuto !== undefined ? { rangeAuto: updates.rangeAuto } : {}),
            ...(updates.holdValue !== undefined ? { holdValue: updates.holdValue } : {}),
          }))
      : undefined,
    connectWire: onAddWire
      ? (sourcePinId, targetPinId, color, label) => {
          onAddWire(sourcePinId, targetPinId, color, label);
          return true;
        }
      : undefined,
    disconnectWireByPin: onDeleteWire
      ? (pinId) => {
          const matching = liveContext.wires.filter(
            (w) => w.sourcePinId === pinId || w.targetPinId === pinId
          );
          matching.forEach((w) => onDeleteWire(w.id));
          return matching.length;
        }
      : undefined,
    toggleCutWireByPin: onToggleCutWire
      ? (pinId, cut) => {
          const matching = liveContext.wires.filter((w) => {
            const touchesPin = w.sourcePinId === pinId || w.targetPinId === pinId;
            if (!touchesPin) return false;
            if (typeof cut === 'boolean') return w.isCut !== cut;
            return true;
          });
          matching.forEach((w) => onToggleCutWire(w.id));
          return matching.length;
        }
      : undefined,
    injectFault: onAddFault,
    clearFaults: onClearAllFaults,
    readMeter: () => ({
      display: liveContext.multimeterDisplay,
      unit: liveContext.multimeterUnit,
      dtcCount: liveContext.activeDTCs.length,
      supplyVolts: liveContext.powerSupply.voltageSetting,
      isPowerOn: liveContext.powerSupply.isOutputEnabled,
      supplyAmps: liveContext.supplyCurrentDrawAmps,
    }),
    setPowerSupplyOutput: onSetPowerSupplyOutput,
    switchTab: (tab) => onNavigateTab(tab),
  });

  const handleConfirmPendingAction = () => {
    const confirmed = offlineVoiceAssistant.confirmPendingAction();
    if (!confirmed) return;
    const replyText = `✅ **Confirmed & Executed**: ${confirmed.actionSummary}`;
    setMessages((prev) =>
      [
        ...prev,
        {
          id: `b_confirm_${Date.now()}`,
          role: 'assistant' as const,
          text: replyText,
          timestamp: Date.now(),
        },
      ].slice(-MAX_CHAT_MESSAGES)
    );
    offlineVoiceAssistant.speak('Confirmed. Executing the queued bench command now.');
    void refreshKnowledgeAndAudit();
  };

  const handleCancelPendingAction = () => {
    const cancelled = offlineVoiceAssistant.cancelPendingAction();
    if (!cancelled) return;
    const replyText = `🛑 **Cancelled**: Discarded queued command "${cancelled.rawCommand}" without changing bench state.`;
    setMessages((prev) =>
      [
        ...prev,
        {
          id: `b_cancel_${Date.now()}`,
          role: 'assistant' as const,
          text: replyText,
          timestamp: Date.now(),
        },
      ].slice(-MAX_CHAT_MESSAGES)
    );
    offlineVoiceAssistant.speak('Cancelled. The queued bench command was discarded.');
    void refreshKnowledgeAndAudit();
  };

  const sendQuery = (
    queryText: string,
    triggerSpeech = true,
    source: VoiceCommandLogSource = 'TEXT_INPUT',
    meta?: VoiceResultMetadata
  ) => {
    const trimmed = queryText.trim();
    if (!trimmed) return;

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text: trimmed,
      timestamp: Date.now(),
    };

    const voiceActions = buildVoiceActions();

    // Centralized Safety & Confirmation Gate evaluation first (Sections 2 & 6)
    const safetyEval = evaluateVoiceCommandSafetyAndRisk({
      rawCommand: trimmed,
      powerSupply: liveContext.powerSupply,
      pins,
      hasPendingConfirmation: Boolean(voiceState.pendingAction),
    });

    if (safetyEval.decision === 'CONFIRMED_PENDING') {
      setMessages((prev) => [...prev, userMsg].slice(-MAX_CHAT_MESSAGES));
      setInput('');
      handleConfirmPendingAction();
      return;
    }

    if (safetyEval.decision === 'CANCELLED_PENDING') {
      setMessages((prev) => [...prev, userMsg].slice(-MAX_CHAT_MESSAGES));
      setInput('');
      handleCancelPendingAction();
      return;
    }

    if (safetyEval.decision === 'REJECTED_SAFETY') {
      offlineVoiceAssistant.addCommandLog({
        source,
        rawTranscript: trimmed,
        normalizedTranscript: trimmed.toLowerCase(),
        confidence: meta?.confidence,
        status: 'REJECTED_SAFETY',
        category: 'SAFETY_INTERLOCK',
        actionDescription: safetyEval.actionSummary,
        spokenReply: safetyEval.spokenReplyEN,
      });

      const botMsg: ChatMessage = {
        id: `b_${Date.now() + 1}`,
        role: 'assistant',
        text: `🛡️ **Electrical Safety Interlock (BLOCK)**:\n\n${safetyEval.safetyReason || safetyEval.spokenReplyEN}`,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg, botMsg].slice(-MAX_CHAT_MESSAGES));
      setInput('');
      if (triggerSpeech) {
        offlineVoiceAssistant.speak(safetyEval.spokenReplyEN);
      }
      void refreshKnowledgeAndAudit();
      return;
    }

    // 0. Check Custom & Preset Voice Macros — pass every step through the safety authorization layer
    const matchedMacro = voiceMacroService.findMatchingMacro(trimmed);
    if (matchedMacro) {
      const macroAuth = authorizeVoiceMacroSteps({
        macroName: matchedMacro.name,
        steps: matchedMacro.steps,
        snapshot: {
          environmentMode: 'SIMULATION_MODE',
          psuOutputEnabled: liveContext.powerSupply.isOutputEnabled,
          psuVoltageSetting: liveContext.powerSupply.voltageSetting,
          psuCurrentLimitAmps: liveContext.powerSupply.currentLimit,
          ocpTripped: false,
          dmmMode: 'V_DC',
        },
      });

      if (macroAuth.overallDecision === 'BLOCK') {
        const blockMsg: ChatMessage = {
          id: `b_${Date.now() + 1}`,
          role: 'assistant',
          text: `🛡️ **Macro Blocked by Safety Interlock**:\n\n${macroAuth.blockedReasonEN || 'One or more macro steps violated bench electrical safety rules.'}`,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, userMsg, blockMsg].slice(-MAX_CHAT_MESSAGES));
        setInput('');
        void refreshKnowledgeAndAudit();
        return;
      }

      if (macroAuth.overallDecision === 'CONFIRM') {
        offlineVoiceAssistant.setPendingAction({
          id: `pending-macro-${Date.now()}`,
          rawCommand: trimmed,
          actionSummary: `Execute Macro "${matchedMacro.name}" (${matchedMacro.steps.length} steps)`,
          riskReason: 'Macro contains state-changing electrical operations requiring confirmation.',
          source,
          confidence: meta?.confidence,
          createdAtMs: Date.now(),
          execute: () => {
            executeMacroSequence(matchedMacro, pins, voiceActions);
          },
        });

        const confirmMsg: ChatMessage = {
          id: `b_${Date.now() + 1}`,
          role: 'assistant',
          text: `⚠️ **Confirmation Required (CONFIRM)**: Macro **"${matchedMacro.name}"** contains state-changing bench operations. Say **"Confirm"** or tap the **Confirm** button below to execute all ${matchedMacro.steps.length} steps.`,
          timestamp: Date.now(),
        };
        setMessages((prev) => [...prev, userMsg, confirmMsg].slice(-MAX_CHAT_MESSAGES));
        setInput('');
        if (triggerSpeech) {
          offlineVoiceAssistant.speak(
            `Confirmation required for macro ${matchedMacro.name}. Say Confirm or tap Confirm to proceed.`
          );
        }
        void refreshKnowledgeAndAudit();
        return;
      }

      const macroResult = executeMacroSequence(matchedMacro, pins, voiceActions);
      offlineVoiceAssistant.addCommandLog({
        source,
        rawTranscript: trimmed,
        normalizedTranscript: `Macro: ${matchedMacro.name} (${macroResult.stepResults.length} steps)`,
        confidence: meta?.confidence,
        status: macroResult.status === 'EXECUTED' ? 'EXECUTED' : 'FAILED',
        category: 'MACRO',
        actionDescription: macroResult.actionDescription,
        spokenReply: macroResult.spokenReply,
      });

      const stepsMarkdown = macroResult.stepResults
        .map((step, idx) => `${idx + 1}. **${step.instruction}** → ${step.actionDescription}`)
        .join('\n');
      const botMsg: ChatMessage = {
        id: `b_${Date.now() + 1}`,
        role: 'assistant',
        text: `⚡ **Voice Macro Executed: ${matchedMacro.name}**\n\n${stepsMarkdown}\n\n${macroResult.spokenReply}`,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg, botMsg].slice(-MAX_CHAT_MESSAGES));
      setInput('');
      if (triggerSpeech) {
        offlineVoiceAssistant.speak(macroResult.spokenReply);
      }
      void refreshKnowledgeAndAudit();
      return;
    }

    // 1. State-changing single command -> queue for confirmation
    if (safetyEval.decision === 'REQUIRES_CONFIRMATION') {
      offlineVoiceAssistant.setPendingAction({
        id: `pending-cmd-${Date.now()}`,
        rawCommand: trimmed,
        actionSummary: safetyEval.actionSummary,
        riskReason: safetyEval.safetyReason || 'State-changing electrical operation',
        source,
        confidence: meta?.confidence,
        createdAtMs: Date.now(),
        proposal: safetyEval.proposal,
        authorization: safetyEval.authorization,
        execute: () => {
          parseAndExecuteVoiceCommand(trimmed, pins, voiceActions);
        },
      });

      offlineVoiceAssistant.addCommandLog({
        source,
        rawTranscript: trimmed,
        normalizedTranscript: trimmed.toLowerCase(),
        confidence: meta?.confidence,
        status: 'PENDING_CONFIRMATION',
        category: 'SAFETY_CONFIRMATION',
        actionDescription: safetyEval.actionSummary,
        spokenReply: safetyEval.spokenReplyEN,
      });

      const confirmMsg: ChatMessage = {
        id: `b_${Date.now() + 1}`,
        role: 'assistant',
        text: `⚠️ **Confirmation Required (CONFIRM)**:\n\n${safetyEval.spokenReplyEN}`,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg, confirmMsg].slice(-MAX_CHAT_MESSAGES));
      setInput('');
      if (triggerSpeech) {
        offlineVoiceAssistant.speak(safetyEval.spokenReplyEN);
      }
      void refreshKnowledgeAndAudit();
      return;
    }

    // 2. Direct single-step low-risk lab voice command
    const commandResult = parseAndExecuteVoiceCommand(trimmed, pins, voiceActions);

    if (commandResult.matched) {
      offlineVoiceAssistant.addCommandLog({
        source,
        rawTranscript: trimmed,
        normalizedTranscript: commandResult.normalizedTranscript || trimmed.toLowerCase(),
        confidence: meta?.confidence,
        status: commandResult.status === 'FAILED' ? 'FAILED' : 'EXECUTED',
        category: commandResult.category || 'DIAGNOSTIC',
        actionDescription: commandResult.actionDescription,
        spokenReply: commandResult.spokenReply,
      });

      const botMsg: ChatMessage = {
        id: `b_${Date.now() + 1}`,
        role: 'assistant',
        text: `⚡ **Voice Command Executed**: ${commandResult.actionDescription}\n\n${commandResult.spokenReply}`,
        timestamp: Date.now(),
      };
      setMessages((prev) => [...prev, userMsg, botMsg].slice(-MAX_CHAT_MESSAGES));
      setInput('');
      if (triggerSpeech) {
        offlineVoiceAssistant.speak(commandResult.spokenReply);
      }
      void refreshKnowledgeAndAudit();
      return;
    }

    // 3. Otherwise, fallback to MiniSearch RAG knowledge query
    const reply = botEngine.ask(trimmed, liveContext);

    offlineVoiceAssistant.addCommandLog({
      source,
      rawTranscript: trimmed,
      normalizedTranscript: commandResult.normalizedTranscript || trimmed.toLowerCase(),
      confidence: meta?.confidence,
      status: 'FALLBACK',
      category: 'DIAGNOSTIC',
      actionDescription: 'Routed to offline diagnostic assistant',
      spokenReply: reply.answer,
    });

    const botMsg: ChatMessage = {
      id: `b_${Date.now() + 1}`,
      role: 'assistant',
      text: reply.answer,
      citations: reply.citations,
      suggestedPrompts: reply.suggestedPrompts,
      timestamp: Date.now(),
    };

    setMessages((prev) => [...prev, userMsg, botMsg].slice(-MAX_CHAT_MESSAGES));
    setInput('');

    if (triggerSpeech) {
      offlineVoiceAssistant.speak(reply.answer);
    }
    void refreshKnowledgeAndAudit();
  };

  const handleToggleVoiceInput = () => {
    if (voiceState.isListening) {
      offlineVoiceAssistant.stopListening();
    } else {
      offlineVoiceAssistant.startListening((spokenText, meta) => {
        if (spokenText) {
          sendQuery(spokenText, true, 'SPEECH_API', meta);
        }
      });
    }
  };

  const handleToggleAutoSpeak = () => {
    offlineVoiceAssistant.toggleAutoSpeak();
  };

  const handleSpeakMessage = (text: string) => {
    if (voiceState.isSpeaking) {
      offlineVoiceAssistant.stopSpeaking();
    } else {
      offlineVoiceAssistant.speak(text, true);
    }
  };

  const handleResetChat = () => {
    offlineVoiceAssistant.stopSpeaking();
    offlineVoiceAssistant.stopListening();
    setMessages([
      {
        id: `welcome_${Date.now()}`,
        role: 'assistant',
        text: `Chat cleared. Local MiniSearch index has **${botEngine.indexedCount} records** loaded and centralized safety authorization is active.`,
        suggestedPrompts: STARTER_PROMPTS.slice(0, 4),
        timestamp: Date.now(),
      },
    ]);
  };

  const renderBadgeIcon = (kind: AssistantCitation['kind']) => {
    switch (kind) {
      case 'OEM_MANUAL':
        return <BookOpen className="w-3 h-3 text-[#B58A58]" />;
      case 'ECU_PINOUT':
        return <Cpu className="w-3 h-3 text-[#B8C1CA]" />;
      case 'PCB_HOTSPOT':
        return <Layers className="w-3 h-3 text-[#D2A052]" />;
      case 'PH_SCENARIO':
        return <Database className="w-3 h-3 text-[#6D9FC4]" />;
      case 'SAVED_DB_LOG':
      case 'SAVED_BENCH':
        return <Database className="w-3 h-3 text-[#4D9A78]" />;
      default:
        return <Activity className="w-3 h-3 text-[#AEB9C4]" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-5 bg-black/80">
      <div className="relative w-full max-w-4xl h-[88vh] flex flex-col rounded-lg border border-[#384550] bg-[#111820] shadow-2xl overflow-hidden font-mono text-[#F0F0ED]">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#384550] bg-[#18222C] shrink-0 gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded border border-[#4D9A78]/55 bg-[#202B35] flex items-center justify-center shrink-0">
              <Bot className="w-4 h-4 text-[#4D9A78]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base font-hud font-bold text-[#F0F0ED] tracking-wide uppercase">
                  Diagnostic Intelligence & Local-First Knowledge Center
                </h2>
                <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-[#4D9A78]/12 border border-[#4D9A78]/55 text-[#7BC4A3] flex items-center gap-1">
                  <WifiOff className="w-2.5 h-2.5" />
                  LOCAL-FIRST READY
                </span>
                <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-[#6D9FC4]/15 border border-[#6D9FC4]/55 text-[#96BEDD] flex items-center gap-1">
                  <ShieldCheck className="w-2.5 h-2.5 text-[#6D9FC4]" />
                  SIMULATION MODE · SAFETY INTERLOCK ON
                </span>
              </div>
              <p className="text-[10px] text-[#AEB9C4] font-sans mt-0.5">
                {botEngine.indexedCount} Static + {knowledgeStats.approvedCount} Learned Verified Records · {knowledgeStats.totalReuseHits} Offline Reuse Hits
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <LocalAiStatusBadge variant="drawer" lang={loadPersistedBilingualLang()} />
            <button
              onClick={handleToggleAutoSpeak}
              className={`p-1.5 rounded border transition flex items-center gap-1 text-[11px] font-mono cursor-pointer ${
                voiceState.autoSpeakReplies
                  ? 'border-[#4D9A78]/60 bg-[#4D9A78]/15 text-[#7BC4A3]'
                  : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED]'
              }`}
              title={
                voiceState.autoSpeakReplies
                  ? 'Voice Assistant Speech Output ON (Click to Mute)'
                  : 'Voice Assistant Speech Output Muted (Click to Enable)'
              }
            >
              {voiceState.autoSpeakReplies ? (
                <Volume2 className="w-4 h-4 text-[#4D9A78]" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#8795A2]" />
              )}
              <span className="hidden sm:inline text-[10px]">
                {voiceState.autoSpeakReplies ? 'Voice ON' : 'Muted'}
              </span>
            </button>

            <button
              onClick={handleResetChat}
              className="p-1.5 rounded border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#F0F0ED] transition cursor-pointer"
              title="Reset Chat"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#F0F0ED] transition cursor-pointer"
              title="Close Assistant"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Navigation Section Tabs (Section 10) */}
        <div className="px-4 py-1.5 bg-[#18222C] border-b border-[#384550] flex items-center justify-between gap-2 flex-wrap shrink-0">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveSection('ASSISTANT_BRIDGE')}
              className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer ${
                activeSection === 'ASSISTANT_BRIDGE'
                  ? 'bg-[#263440] border border-[#B58A58] text-[#F0F0ED]'
                  : 'bg-[#202B35] border border-[#384550] text-[#8795A2] hover:text-[#AEB9C4]'
              }`}
            >
              <Zap className="w-3 h-3 text-[#B58A58]" />
              <span>Voice & Diagnostic Bridge</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('KNOWLEDGE_CENTER')}
              className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer ${
                activeSection === 'KNOWLEDGE_CENTER'
                  ? 'bg-[#263440] border border-[#4D9A78]/70 text-[#7BC4A3]'
                  : 'bg-[#202B35] border border-[#384550] text-[#8795A2] hover:text-[#AEB9C4]'
              }`}
            >
              <Database className="w-3 h-3" />
              <span>Knowledge Center ({knowledgeStats.totalRecords})</span>
              {knowledgeStats.conflictCount > 0 && (
                <span className="px-1.5 py-0.2 bg-[#CF6464]/15 border border-[#CF6464]/60 text-[#E59292] rounded text-[9px]">
                  {knowledgeStats.conflictCount} Conflict
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('SAFETY_AUDIT')}
              className={`px-2.5 py-1 rounded text-[10px] font-bold uppercase tracking-wider transition flex items-center gap-1.5 cursor-pointer ${
                activeSection === 'SAFETY_AUDIT'
                  ? 'bg-[#263440] border border-[#6D9FC4]/70 text-[#96BEDD]'
                  : 'bg-[#202B35] border border-[#384550] text-[#8795A2] hover:text-[#AEB9C4]'
              }`}
            >
              <ShieldCheck className="w-3 h-3" />
              <span>Safety Audit ({auditCount})</span>
            </button>
          </div>

          <div className="flex items-center gap-3 text-[10px] text-[#AEB9C4] tabular-nums">
            <span>
              PSU:{' '}
              <strong className={liveContext.powerSupply.isOutputEnabled ? 'text-[#4D9A78]' : 'text-[#CF6464]'}>
                {liveContext.powerSupply.isOutputEnabled ? `${liveContext.powerSupply.voltageSetting.toFixed(1)}V ON` : 'OFF'}
              </strong>
            </span>
            <span>
              DRAW: <strong className="text-[#D2A052]">{liveContext.supplyCurrentDrawAmps.toFixed(2)}A</strong>
            </span>
            <span>
              DTCs:{' '}
              <strong className={liveContext.activeDTCs.length > 0 ? 'text-[#CF6464]' : 'text-[#4D9A78]'}>
                {liveContext.activeDTCs.length > 0
                  ? liveContext.activeDTCs.map((d) => d.code).join(', ')
                  : 'NONE'}
              </strong>
            </span>
          </div>
        </div>

        {/* Pending Safety Confirmation Bar */}
        {voiceState.pendingAction && (
          <div className="px-4 py-2 bg-[#D2A052]/12 border-b border-[#D2A052]/65 flex items-center justify-between gap-2 flex-wrap shrink-0">
            <div className="flex items-center gap-2 text-[11px] text-[#E4BA75]">
              <ShieldAlert className="w-4 h-4 text-[#D2A052] shrink-0" />
              <div>
                <span className="font-bold uppercase">Safety Authorization Pending: </span>
                <span>{voiceState.pendingAction.actionSummary}</span>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleConfirmPendingAction}
                className="px-2.5 py-1 rounded border border-[#4D9A78]/65 bg-[#4D9A78]/15 hover:bg-[#4D9A78]/25 text-[#7BC4A3] text-[10px] font-bold uppercase cursor-pointer"
              >
                Confirm & Execute
              </button>
              <button
                type="button"
                onClick={handleCancelPendingAction}
                className="px-2.5 py-1 rounded border border-[#CF6464]/65 bg-[#CF6464]/12 hover:bg-[#CF6464]/20 text-[10px] text-[#E59292] uppercase cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: VOICE & DIAGNOSTIC BRIDGE */}
        {activeSection === 'ASSISTANT_BRIDGE' && (
          <>
            <div className="px-4 py-2 bg-[#18222C] border-b border-[#384550] flex items-center justify-between gap-2 overflow-x-auto scrollbar-none shrink-0">
              <div className="flex items-center gap-1.5">
                {STARTER_PROMPTS.map((p, idx) => (
                  <button
                    key={idx}
                    onClick={() => sendQuery(p)}
                    className="border border-[#384550] bg-[#202B35] hover:bg-[#263440] hover:border-[#B58A58] text-[10px] px-2.5 py-1 rounded text-[#AEB9C4] hover:text-[#F0F0ED] whitespace-nowrap transition cursor-pointer"
                  >
                    {p}
                  </button>
                ))}
              </div>
              <button
                onClick={() => sendQuery('Diagnose my current bench')}
                className="border border-[#4D9A78]/65 bg-[#4D9A78]/15 hover:bg-[#4D9A78]/25 text-[#7BC4A3] px-2.5 py-1 rounded text-[10px] font-bold flex items-center gap-1 shrink-0 transition cursor-pointer"
              >
                <Sparkles className="w-3 h-3" />
                <span>Diagnose Live Bench</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-4 bg-[#111820]">
              {messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col gap-2 max-w-[92%] ${
                    msg.role === 'user' ? 'self-end items-end' : 'self-start items-start'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <div
                      className={`rounded px-3.5 py-2.5 text-xs font-sans leading-relaxed whitespace-pre-wrap border ${
                        msg.role === 'user'
                          ? 'bg-[#263440] border-[#B58A58]/70 text-[#F0F0ED]'
                          : 'bg-[#202B35] border-[#384550] text-[#F0F0ED]'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {msg.role === 'assistant' && voiceState.hasSpeechSynthesis && (
                      <button
                        onClick={() => handleSpeakMessage(msg.text)}
                        className="p-1.5 rounded border border-[#384550] bg-[#202B35] hover:bg-[#263440] text-[#AEB9C4] hover:text-[#4D9A78] transition shrink-0 cursor-pointer"
                        title={voiceState.isSpeaking ? 'Stop speaking' : 'Read message aloud (offline voice)'}
                      >
                        <Volume2 className={`w-3.5 h-3.5 ${voiceState.isSpeaking ? 'text-[#4D9A78]' : ''}`} />
                      </button>
                    )}
                  </div>

                  {msg.citations && msg.citations.length > 0 && (
                    <div className="w-full flex flex-col gap-1.5 mt-0.5">
                      <span className="text-[9px] text-[#8795A2] uppercase tracking-wider font-mono">
                        Matched Knowledge Sources ({msg.citations.length}):
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {msg.citations.slice(0, 4).map((cit) => (
                          <div
                            key={cit.id}
                            className="rounded border border-[#384550] bg-[#18222C] p-2.5 flex flex-col justify-between gap-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-1.5 min-w-0">
                                {renderBadgeIcon(cit.kind)}
                                <span className="text-[10px] font-bold text-[#F0F0ED] truncate">
                                  {cit.title}
                                </span>
                              </div>
                              <span className="text-[9px] text-[#8795A2] font-mono shrink-0">
                                {cit.kind.replace(/_/g, ' ')}
                              </span>
                            </div>
                            <p className="text-[10px] text-[#AEB9C4] font-sans line-clamp-2">
                              {cit.snippet}
                            </p>
                            {cit.actionTab && (
                              <button
                                onClick={() => {
                                  onNavigateTab(cit.actionTab!, cit.targetPinId);
                                  onClose();
                                }}
                                className="self-start text-[10px] text-[#B58A58] hover:text-[#C39866] flex items-center gap-1 font-mono font-semibold cursor-pointer"
                              >
                                <span>Open {cit.actionTab.replace('_', ' ')}</span>
                                <ArrowRight className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {msg.suggestedPrompts && msg.suggestedPrompts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mt-0.5">
                      {msg.suggestedPrompts.map((sp, i) => (
                        <button
                          key={i}
                          onClick={() => sendQuery(sp)}
                          className="border border-[#384550] bg-[#202B35] hover:border-[#B58A58] hover:bg-[#263440] text-[10px] px-2 py-0.5 rounded text-[#AEB9C4] hover:text-[#F0F0ED] transition font-sans cursor-pointer"
                        >
                          {sp}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ))}
              <div ref={scrollEndRef} />
            </div>
          </>
        )}

        {/* TAB 2 & TAB 3: SHARED KNOWLEDGE CENTER & SAFETY AUDIT */}
        {(activeSection === 'KNOWLEDGE_CENTER' || activeSection === 'SAFETY_AUDIT') && (
          <KnowledgeCenterPanel
            initialSection={activeSection}
            hideSectionSwitcher={true}
            onStatsChange={(next) => {
              setKnowledgeStats(next);
              setAuditCount(next.auditCount);
            }}
          />
        )}

        {/* Voice Listening Wave & Live Interim Transcript Indicator */}
        {voiceState.isListening && (
          <div className="px-4 py-1.5 bg-[#D2A052]/12 border-t border-[#D2A052]/60 flex items-center justify-between text-[11px] text-[#E4BA75] shrink-0 animate-in fade-in">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-[#D2A052] animate-ping shrink-0" />
              <span className="font-bold shrink-0">Listening:</span>
              <span className="text-[#F0F0ED] font-mono text-[10px] truncate">
                {voiceState.interimTranscript
                  ? `"${voiceState.interimTranscript}"`
                  : '(Try: "Attach black probe to ground", "Set multimeter to 20 volts")'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => offlineVoiceAssistant.stopListening()}
              className="border border-[#CF6464]/65 bg-[#CF6464]/12 hover:bg-[#CF6464]/20 text-[10px] text-[#E59292] hover:text-[#F0F0ED] px-2 py-0.5 rounded shrink-0 cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
        {voiceState.error && (
          <div className="px-4 py-1.5 bg-[#D2A052]/12 border-t border-[#D2A052]/55 flex items-center justify-between text-[10px] text-[#E4BA75] shrink-0">
            <span>{voiceState.error}</span>
            <button
              type="button"
              onClick={() => offlineVoiceAssistant.clearError()}
              className="text-[#E4BA75] hover:text-[#F0F0ED] px-1.5 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Input Form with Offline Voice Mic Button */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendQuery(input);
          }}
          className="p-3 bg-[#18222C] border-t border-[#384550] flex items-center gap-2 shrink-0"
        >
          {voiceState.hasSpeechRecognition && (
            <button
              type="button"
              onClick={handleToggleVoiceInput}
              className={`p-2 rounded border transition flex items-center justify-center cursor-pointer ${
                voiceState.isListening
                  ? 'border-[#D2A052] bg-[#D2A052]/20 text-[#E4BA75] animate-pulse'
                  : 'border-[#384550] bg-[#202B35] text-[#AEB9C4] hover:text-[#F0F0ED] hover:border-[#B58A58]'
              }`}
              title={
                voiceState.isListening
                  ? 'Listening... Click to stop voice input'
                  : 'Click to speak lab command hands-free (Web Speech Voice)'
              }
            >
              <Mic className="w-4 h-4" />
            </button>
          )}

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              voiceState.isListening
                ? 'Listening to your voice command...'
                : 'Type or speak command ("Set voltage to 12V", "Attach probe to pin 7", "Confirm")...'
            }
            className="flex-1 rounded border border-[#384550] bg-[#111820] px-3.5 py-2 text-xs text-[#F0F0ED] placeholder-[#8795A2] focus:outline-none focus:border-[#B58A58] font-sans"
          />
          <button
            type="submit"
            disabled={!input.trim()}
            className="px-4 py-2 rounded bg-[#B58A58] hover:bg-[#C39866] disabled:opacity-50 text-[#111820] text-xs font-bold flex items-center gap-1.5 transition cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
