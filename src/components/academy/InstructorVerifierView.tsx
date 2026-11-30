/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useTrialAccess } from '../../context/TrialAccessContext';
import {
  verifyAcademyLabReport,
  type AcademyVerificationOutcome,
} from '../../utils/academy/labCryptoVerifier';
import type { BilingualLang } from '../../types/aiAssistant';

interface InstructorVerifierViewProps {
  isOpen: boolean;
  onClose: () => void;
  lang: BilingualLang;
}

export const InstructorVerifierView: React.FC<InstructorVerifierViewProps> = ({
  isOpen,
  onClose,
  lang,
}) => {
  const { isAdminUnlocked, openAccessModal } = useTrialAccess();
  const [activeTab, setActiveTab] = useState<'PASTE' | 'CAMERA'>('PASTE');
  const [rawInput, setRawInput] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [outcome, setOutcome] = useState<AcademyVerificationOutcome | null>(null);
  const [cameraNotice, setCameraNotice] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen || activeTab !== 'CAMERA') {
      stopCamera();
      return;
    }

    let cancelled = false;
    const startCamera = async () => {
      setCameraNotice(null);
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraNotice('Camera access is unavailable in this browser. Switch to Paste Hash / Payload tab.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        const win = window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (el: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        };
        if (!win.BarcodeDetector) {
          setCameraNotice(
            'Camera preview active, but native BarcodeDetector is unavailable in this browser. Copy/paste the QR token or 64-character SHA-256 hash into the Paste tab.'
          );
          return;
        }
        const detector = new win.BarcodeDetector({ formats: ['qr_code'] });
        const scanFrame = async () => {
          if (cancelled || !videoRef.current) return;
          try {
            const codes = await detector.detect(videoRef.current);
            const first = codes.find((c) => c.rawValue)?.rawValue;
            if (first) {
              setRawInput(first);
              setActiveTab('PASTE');
              const res = await verifyAcademyLabReport(first);
              setOutcome(res);
              return;
            }
          } catch {
            // Keep scanning while active
          }
          if (!cancelled) {
            window.setTimeout(() => void scanFrame(), 450);
          }
        };
        void scanFrame();
      } catch {
        setCameraNotice('Camera permission denied or unavailable. Use Paste Hash / Payload tab.');
      }
    };

    void startCamera();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, activeTab, stopCamera]);

  if (!isOpen) return null;

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsVerifying(true);
    try {
      const res = await verifyAcademyLabReport(rawInput);
      setOutcome(res);
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div
      data-testid="instructor-verifier-view"
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Instructor QR & SHA-256 Verification Console"
    >
      <div className="w-full max-w-xl rounded-xl border border-[#384550] bg-[#111820] shadow-2xl overflow-hidden text-[#F0F0ED]">
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#384550] bg-[#18222C]">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#B58A58]" />
            <h2 className="font-hud text-sm font-bold text-[#F0F0ED]">
              Instructor QR &amp; SHA-256 PDF Verifier
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1 rounded border border-[#384550] bg-[#202B35] hover:bg-[#303D48] text-[#AEB9C4] hover:text-[#F0F0ED] cursor-pointer"
            aria-label="Close Instructor Verifier"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {!isAdminUnlocked ? (
          <div className="p-6 text-center space-y-3">
            <div className="mx-auto w-11 h-11 rounded-full border border-[#D2A052]/55 bg-[#D2A052]/12 flex items-center justify-center">
              <Lock className="w-5 h-5 text-[#D2A052]" />
            </div>
            <h3 className="font-hud text-sm font-bold text-[#E4BA75]">
              Master Admin PIN Required
            </h3>
            <p className="text-xs text-[#AEB9C4] max-w-md mx-auto">
              Instructor cryptographic verification is locked behind the Master Admin PIN to preserve institutional integrity.
            </p>
            <button
              type="button"
              onClick={() => openAccessModal({ tab: 'ADMIN_GEN' })}
              className="hw-btn hw-btn-amber px-4 py-2 rounded-md font-mono text-xs font-semibold cursor-pointer"
            >
              Unlock with Master Admin PIN
            </button>
          </div>
        ) : (
          <div className="p-4 space-y-3 text-xs">
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('PASTE')}
                className={`flex-1 py-1.5 rounded-md border font-mono text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'PASTE'
                    ? 'border-[#B58A58] bg-[#263440] text-[#F0F0ED]'
                    : 'border-[#384550] bg-[#202B35] text-[#8795A2] hover:text-[#F0F0ED]'
                }`}
              >
                <ClipboardCheck className="w-3.5 h-3.5 text-[#B58A58]" />
                <span>Paste Hash / QR Payload</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('CAMERA')}
                className={`flex-1 py-1.5 rounded-md border font-mono text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  activeTab === 'CAMERA'
                    ? 'border-[#B58A58] bg-[#263440] text-[#F0F0ED]'
                    : 'border-[#384550] bg-[#202B35] text-[#8795A2] hover:text-[#F0F0ED]'
                }`}
              >
                <Camera className="w-3.5 h-3.5 text-[#B8C1CA]" />
                <span>Live Camera QR Scanner</span>
              </button>
            </div>

            {activeTab === 'CAMERA' ? (
              <div className="space-y-2">
                <div className="rounded-lg overflow-hidden border border-[#384550] bg-black aspect-video flex items-center justify-center">
                  <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
                </div>
                {cameraNotice && (
                  <p className="text-[11px] font-mono text-[#E4BA75]">{cameraNotice}</p>
                )}
              </div>
            ) : (
              <form onSubmit={handleVerify} className="space-y-2.5">
                <textarea
                  rows={3}
                  value={rawInput}
                  onChange={(e) => setRawInput(e.target.value)}
                  placeholder="Paste AELP1|... QR token or 64-character SHA-256 hex digest from student exam PDF"
                  className="w-full rounded-md border border-[#384550] bg-[#18222C] p-2.5 font-mono text-[11px] text-[#F0F0ED] placeholder-[#8795A2] focus:border-[#B58A58] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isVerifying || !rawInput.trim()}
                  className="w-full py-2 rounded-md border border-[#B58A58] bg-[#B58A58] hover:bg-[#C39866] disabled:opacity-50 font-mono text-xs font-bold text-[#111820] cursor-pointer"
                >
                  {isVerifying ? 'Recomputing SHA-256 Digest...' : 'Verify Session Authenticity'}
                </button>
              </form>
            )}

            {/* Tamper-Proof Verification Result Card */}
            {outcome && (
              <div
                data-verification-badge={outcome.badge}
                className={`rounded-lg border p-3.5 space-y-2 ${
                  outcome.valid
                    ? 'border-[#4D9A78]/65 bg-[#4D9A78]/12'
                    : 'border-[#CF6464]/65 bg-[#CF6464]/12'
                }`}
              >
                <div className="flex items-center gap-2 font-hud text-xs font-bold">
                  {outcome.valid ? (
                    <>
                      <CheckCircle2 className="w-4 h-4 text-[#4D9A78] shrink-0" />
                      <span className="text-[#7BC4A3]">VERIFIED GENUINE SESSION</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-4 h-4 text-[#CF6464] shrink-0" />
                      <span className="text-[#E59292]">TAMPERED / INVALID SIGNATURE</span>
                    </>
                  )}
                </div>

                <p className="text-[11px] text-[#F0F0ED]">
                  {lang === 'TL' ? outcome.messageTaglish : outcome.messageEnglish}
                </p>

                {outcome.payload && (
                  <div className="rounded border border-[#384550] bg-[#18222C] p-2.5 font-mono text-[10.5px] space-y-1 text-[#AEB9C4]">
                    <div>
                      Student:{' '}
                      <strong className="text-[#F0F0ED]">
                        {outcome.payload.student.firstName} {outcome.payload.student.lastName} (
                        {outcome.payload.student.studentAccountCode})
                      </strong>
                    </div>
                    <div>
                      Module:{' '}
                      <strong className="text-[#96BEDD]">
                        {outcome.payload.module.exerciseCode} — {outcome.payload.module.titleTaglish}
                      </strong>
                    </div>
                    <div>
                      PSU: {outcome.payload.benchConditions.psuVoltageSetting}V · Steps:{' '}
                      {outcome.payload.stepResults.length} · Generated:{' '}
                      {outcome.payload.generatedAtIso}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
