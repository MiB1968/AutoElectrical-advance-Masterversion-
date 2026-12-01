/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import type { ObdConnectionState } from './ObdTypes';

export interface ObdStateTransitionEvent {
  previousState: ObdConnectionState;
  currentState: ObdConnectionState;
  reason: string;
  errorDetail?: string;
  timestampMs: number;
}

const ALLOWED_TRANSITIONS: Record<ObdConnectionState, readonly ObdConnectionState[]> = {
  DISCONNECTED: ['BLUETOOTH_CONNECTING', 'RECONNECTING', 'ERROR'],
  BLUETOOTH_CONNECTING: ['BLUETOOTH_CONNECTED', 'DISCONNECTED', 'ERROR'],
  BLUETOOTH_CONNECTED: ['ADAPTER_INITIALIZING', 'DISCONNECTED', 'RECONNECTING', 'ERROR'],
  ADAPTER_INITIALIZING: ['ADAPTER_READY', 'DISCONNECTED', 'RECONNECTING', 'ERROR'],
  ADAPTER_READY: ['PROTOCOL_DETECTING', 'ECU_CONNECTING', 'DISCONNECTED', 'RECONNECTING', 'ERROR'],
  PROTOCOL_DETECTING: ['ECU_CONNECTING', 'ECU_RESPONDING', 'ADAPTER_READY', 'DISCONNECTED', 'RECONNECTING', 'ERROR'],
  ECU_CONNECTING: ['ECU_RESPONDING', 'ADAPTER_READY', 'DISCONNECTED', 'RECONNECTING', 'ERROR'],
  ECU_RESPONDING: ['LIVE_DIAGNOSTICS', 'ECU_CONNECTING', 'ADAPTER_READY', 'DISCONNECTED', 'RECONNECTING', 'ERROR'],
  LIVE_DIAGNOSTICS: ['ECU_RESPONDING', 'ADAPTER_READY', 'DISCONNECTED', 'RECONNECTING', 'ERROR'],
  RECONNECTING: ['BLUETOOTH_CONNECTING', 'BLUETOOTH_CONNECTED', 'DISCONNECTED', 'ERROR'],
  ERROR: ['DISCONNECTED', 'BLUETOOTH_CONNECTING', 'RECONNECTING', 'ADAPTER_INITIALIZING'],
};

export class ObdStateMachine {
  private currentState: ObdConnectionState = 'DISCONNECTED';
  private lastError: string | null = null;
  private readonly history: ObdStateTransitionEvent[] = [];
  private readonly listeners = new Set<(event: ObdStateTransitionEvent) => void>();
  private readonly onSessionBoundaryCallbacks = new Set<(reason: string) => void>();

  public getState(): ObdConnectionState {
    return this.currentState;
  }

  public getLastError(): string | null {
    return this.lastError;
  }

  public getHistory(): readonly ObdStateTransitionEvent[] {
    return [...this.history];
  }

  public canTransitionTo(targetState: ObdConnectionState): boolean {
    if (targetState === this.currentState) return true;
    return ALLOWED_TRANSITIONS[this.currentState].includes(targetState);
  }

  public transition(
    targetState: ObdConnectionState,
    reason: string,
    errorDetail?: string
  ): ObdStateTransitionEvent {
    if (targetState !== this.currentState && !this.canTransitionTo(targetState)) {
      throw new Error(
        `Invalid OBD-II state transition from "${this.currentState}" to "${targetState}" (${reason}).`
      );
    }

    const previousState = this.currentState;
    this.currentState = targetState;
    if (targetState === 'ERROR') {
      this.lastError = errorDetail || reason;
    } else if (targetState === 'DISCONNECTED' || targetState === 'ADAPTER_READY') {
      this.lastError = null;
    }

    const event: ObdStateTransitionEvent = {
      previousState,
      currentState: targetState,
      reason,
      errorDetail,
      timestampMs: Date.now(),
    };

    this.history.push(event);
    if (this.history.length > 100) {
      this.history.shift();
    }

    // Any transition to DISCONNECTED, RECONNECTING, ERROR, or BLUETOOTH_CONNECTING invalidates Mode 04 safety tokens
    if (
      targetState === 'DISCONNECTED' ||
      targetState === 'RECONNECTING' ||
      targetState === 'ERROR' ||
      targetState === 'BLUETOOTH_CONNECTING'
    ) {
      this.onSessionBoundaryCallbacks.forEach((cb) => {
        try {
          cb(`State transitioned to ${targetState}: ${reason}`);
        } catch {
          // Do not allow listener errors to disrupt state machine
        }
      });
    }

    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch {
        // Ignore subscriber error
      }
    });

    return event;
  }

  public subscribe(listener: (event: ObdStateTransitionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public onSessionBoundaryChange(callback: (reason: string) => void): () => void {
    this.onSessionBoundaryCallbacks.add(callback);
    return () => {
      this.onSessionBoundaryCallbacks.delete(callback);
    };
  }

  public reset(reason = 'Manual reset to DISCONNECTED'): void {
    if (this.currentState !== 'DISCONNECTED') {
      this.transition('DISCONNECTED', reason);
    } else {
      this.lastError = null;
    }
  }
}
