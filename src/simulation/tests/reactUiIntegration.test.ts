/*
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 RMATi- Ruben Modern Auto-motive-electrical Technology innovations
 */

import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { JSDOM } from 'jsdom';

const STATIC_ASSET_RE = /\.(jpg|jpeg|png|webp|svg|gif|css)(\?.*)?$/i;
registerHooks({
  load(url, context, nextLoad) {
    if (STATIC_ASSET_RE.test(url)) {
      return {
        format: 'module',
        shortCircuit: true,
        source: 'export default "/assets/mock-asset";',
      };
    }
    return nextLoad(url, context);
  },
});

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'https://autoelectriclab-pro.vercel.app/',
});

const globalTargets: Record<string, unknown> = {
  window: dom.window,
  document: dom.window.document,
  navigator: dom.window.navigator,
  HTMLElement: dom.window.HTMLElement,
  SVGElement: dom.window.SVGElement,
  Node: dom.window.Node,
  Element: dom.window.Element,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  HTMLInputElement: dom.window.HTMLInputElement,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
};

for (const [key, val] of Object.entries(globalTargets)) {
  Object.defineProperty(globalThis, key, {
    value: val,
    configurable: true,
    writable: true,
  });
}

if (!dom.window.matchMedia) {
  dom.window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof dom.window.matchMedia;
}
if (!dom.window.HTMLElement.prototype.scrollIntoView) {
  dom.window.HTMLElement.prototype.scrollIntoView = () => {};
}
Object.defineProperty(dom.window, 'scrollTo', {
  value: () => {},
  configurable: true,
  writable: true,
});
if (typeof dom.window.requestAnimationFrame !== 'function') {
  Object.defineProperty(dom.window, 'requestAnimationFrame', {
    value: (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0),
    configurable: true,
    writable: true,
  });
}
if (typeof dom.window.cancelAnimationFrame !== 'function') {
  Object.defineProperty(dom.window, 'cancelAnimationFrame', {
    value: (id: number) => clearTimeout(id),
    configurable: true,
    writable: true,
  });
}

(async () => {
  const React = await import('react');
  const { cleanup, fireEvent, render, screen } = await import('@testing-library/react');
  const { IntroductionPinLandingPage } = await import('../../components/IntroductionPinLandingPage');
  const { PcbToolbar } = await import('../../components/pcb/PcbToolbar');
  const { SAMPLE_PCB_BOARDS } = await import('../../data/samplePcbBoards');

  // 1. Real DOM test: Executive Gmail Landing Gate renders without PIN clutter and enters Gmail Sign-In view
  render(React.createElement(IntroductionPinLandingPage));
  const enterBtn = await screen.findByTestId('enter-laboratory-btn');
  assert.ok(enterBtn, 'Expected Enter Laboratory CTA in rendered DOM');
  fireEvent.click(enterBtn);

  const gmailGate = await screen.findByTestId('executive-gmail-gate');
  assert.ok(gmailGate, 'Expected Executive Gmail Auth gate after clicking Enter Laboratory');
  assert.equal(screen.queryByPlaceholderText(/8-digit PIN/i), null, 'Technician PIN input must not appear in Executive Edition');
  assert.ok(screen.getByTestId('super-admin-role-policy'), 'Expected Super Admin role policy table');
  assert.ok(screen.getByTestId('executive-google-signin-btn'), 'Expected prominent Gmail Sign-In button');
  cleanup();

  // 2. Real DOM test: PcbToolbar renders Undo/Redo actions and dispatches handlers accurately
  let undoCalls = 0;
  let redoCalls = 0;
  render(
    React.createElement(PcbToolbar, {
      sampleBoards: SAMPLE_PCB_BOARDS,
      oemBoards: [],
      selectedBoard: SAMPLE_PCB_BOARDS[0],
      uploadedImageUrl: null,
      peakBoardTempC: 42.5,
      criticalAuditCount: 0,
      auditCount: 1,
      isAnalyzing: false,
      statusMessage: 'Ready',
      showAddPartMenu: false,
      isSavingScan: false,
      showSavedScansPanel: false,
      savedScansCount: 0,
      canUndo: true,
      canRedo: false,
      onUndo: () => {
        undoCalls += 1;
      },
      onRedo: () => {
        redoCalls += 1;
      },
      onLoadSample: () => {},
      onSelectThermalTab: () => {},
      onSelectAuditTab: () => {},
      onToggleAddPartMenu: () => {},
      onRerunLocalCv: () => {},
      onSavePcbToCloud: () => {},
      onToggleSavedScansPanel: () => {},
      onUploadFile: () => {},
      onExportJson: () => {},
      onAddCustomComponent: () => {},
    })
  );

  const undoBtn = screen.getByTestId('pcb-undo-btn') as HTMLButtonElement;
  const redoBtn = screen.getByTestId('pcb-redo-btn') as HTMLButtonElement;
  assert.equal(undoBtn.disabled, false);
  assert.equal(redoBtn.disabled, true);
  fireEvent.click(undoBtn);
  fireEvent.click(redoBtn);
  assert.equal(undoCalls, 1);
  assert.equal(redoCalls, 0);
  cleanup();

  console.log('PASS React Testing Library + JSDOM DOM integration suite');
})().catch((err) => {
  console.error('FAIL React DOM UI integration test:', err);
  process.exit(1);
});
