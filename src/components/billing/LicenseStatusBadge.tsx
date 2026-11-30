/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import React, { useEffect, useState } from 'react';
import { Crown, ShieldAlert, Sparkles } from 'lucide-react';
import {
  subscribeOfflineLicenseStatus,
  type LicenseStatusView,
} from '../../services/billing/licenseVerificationService';
import type { BilingualLang } from '../../types/aiAssistant';

interface LicenseStatusBadgeProps {
  lang: BilingualLang;
  onClick: () => void;
}

export const LicenseStatusBadge: React.FC<LicenseStatusBadgeProps> = ({
  lang,
  onClick,
}) => {
  const [statusView, setStatusView] = useState<LicenseStatusView | null>(null);

  useEffect(() => {
    return subscribeOfflineLicenseStatus(setStatusView);
  }, []);

  const status = statusView?.status || 'FREE_TRIAL';

  if (status === 'CLOCK_TAMPER_DETECTED') {
    return (
      <button
        type="button"
        data-testid="license-status-badge"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border border-[#CF6464]/70 bg-[#CF6464]/15 text-[#E59292] font-mono text-[10.5px] font-bold cursor-pointer"
        title={statusView?.messageEnglish}
      >
        <ShieldAlert className="w-3.5 h-3.5 text-[#CF6464] shrink-0" />
        <span>CLOCK TAMPER LOCKED</span>
      </button>
    );
  }

  if (status === 'PRO_ACTIVE' && statusView) {
    return (
      <button
        type="button"
        data-testid="license-status-badge"
        onClick={onClick}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border border-[#4D9A78]/65 bg-[#4D9A78]/15 text-[#7BC4A3] hover:bg-[#4D9A78]/25 font-mono text-[10.5px] font-semibold cursor-pointer"
        title={statusView.licenseKey || 'Active Offline PRO License'}
      >
        <Crown className="w-3.5 h-3.5 text-[#B58A58] shrink-0" />
        <span>
          {lang === 'TL'
            ? `PRO LICENSE · ${statusView.daysRemaining} Araw ang Natitira`
            : `PRO LICENSE · ${statusView.daysRemaining} Days Left`}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid="license-status-badge"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[3px] border border-[#B58A58]/60 bg-[#18222C] hover:bg-[#263440] text-[#F0F0ED] font-mono text-[10.5px] font-semibold cursor-pointer"
    >
      <Sparkles className="w-3.5 h-3.5 text-[#B58A58] shrink-0" />
      <span>{lang === 'TL' ? 'FREE / TRIAL · Upgrade' : 'FREE / TRIAL · Upgrade'}</span>
    </button>
  );
};
