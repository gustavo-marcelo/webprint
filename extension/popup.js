'use strict';

import { STORAGE_KEY, loadConfig, loadDefaults, validate } from './shared.js';

const $ = (selector) => document.querySelector(selector);
const els = {};

const CAPTURE_PAGE = 'capture.html';

function setStatus(message, isError = false) {
  els.status.textContent = message || '';
  els.status.className = isError ? 'error' : '';
}

function fillForm(cfg) {
  els.folder.value = cfg.output?.folder ?? '';
  els.format.value = cfg.output?.format ?? 'png';
  els.sequenceDigits.value = cfg.output?.sequenceDigits ?? 3;
  els.startAt.value = cfg.output?.startAt ?? 1;
  els.conflictAction.value = cfg.output?.conflictAction ?? 'overwrite';
  els.settleMs.value = cfg.capture?.settleMs ?? 300;
  els.preloadStepMs.value = cfg.capture?.preloadStepMs ?? 120;
  els.preloadPass.checked = cfg.capture?.preloadPass !== false;
  els.restoreScroll.checked = cfg.capture?.restoreScroll !== false;
}

function numberValue(input) {
  return input.value.trim() === '' ? NaN : Number(input.value);
}

function readForm() {
  const cfg = {
    output: {
      folder: els.folder.value.trim(),
      format: els.format.value,
      sequenceDigits: numberValue(els.sequenceDigits),
      startAt: numberValue(els.startAt),
      conflictAction: els.conflictAction.value
    },
    capture: {
      settleMs: numberValue(els.settleMs),
      preloadPass: els.preloadPass.checked,
      preloadStepMs: numberValue(els.preloadStepMs),
      restoreScroll: els.restoreScroll.checked
    }
  };
  const errors = validate(cfg);
  if (errors.length) {
    setStatus(errors.join(' '), true);
    return null;
  }
  return cfg;
}

async function getTargetTab() {
  let tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  let tab = tabs[0];
  const isPage = (candidate) => !!candidate && /^https?:\/\//i.test(candidate.url || '');
  if (!isPage(tab)) {
    const fallback = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (isPage(fallback[0])) tab = fallback[0];
  }
  if (!isPage(tab)) {
    throw new Error('Abra uma página http:// ou https:// e clique no ícone da extensão.');
  }
  return tab;
}

async function openCapturePage(tabId, autostart) {
  const query =
    `?tabId=${tabId}` + (autostart ? `&autostart=1&t=${Date.now()}` : '');
  const url = chrome.runtime.getURL(CAPTURE_PAGE) + query;
  const existing = await chrome.tabs.query({ url: chrome.runtime.getURL(CAPTURE_PAGE) });
  if (existing.length) {
    await chrome.tabs.update(existing[0].id, { url, active: true });
    if (existing.length > 1) {
      await chrome.tabs.remove(existing.slice(1).map((tab) => tab.id));
    }
    return existing[0];
  }
  return chrome.tabs.create({ url, active: true });
}

document.addEventListener('DOMContentLoaded', async () => {
  for (const id of [
    'folder', 'format', 'sequenceDigits', 'startAt', 'conflictAction',
    'settleMs', 'preloadStepMs', 'preloadPass', 'restoreScroll',
    'btnReset', 'btnSave', 'btnStart', 'btnPanel', 'status'
  ]) {
    els[id] = $('#' + id);
  }

  try {
    fillForm(await loadConfig());
    setStatus('Ajustes prontos. Abra a página desejada e clique em capturar.');
  } catch (error) {
    setStatus(`Falha ao carregar ajustes: ${error.message}`, true);
  }

  els.btnReset.addEventListener('click', async () => {
    try {
      fillForm(await loadDefaults());
      setStatus('Padrões restaurados no formulário (salve para persistir).');
    } catch (error) {
      setStatus(`Falha ao restaurar padrões: ${error.message}`, true);
    }
  });

  els.btnSave.addEventListener('click', async () => {
    const cfg = readForm();
    if (!cfg) return;
    await chrome.storage.local.set({ [STORAGE_KEY]: cfg });
    setStatus('Ajustes salvos neste navegador.');
  });

  els.btnStart.addEventListener('click', async () => {
    const cfg = readForm();
    if (!cfg) return;
    let tab;
    try {
      tab = await getTargetTab();
    } catch (error) {
      setStatus(error.message, true);
      return;
    }
    await chrome.storage.local.set({ [STORAGE_KEY]: cfg });
    await openCapturePage(tab.id, true);
    setStatus('Painel de captura aberto. Acompanhe por lá.');
  });

  els.btnPanel.addEventListener('click', async () => {
    let tabId = 0;
    try {
      tabId = (await getTargetTab()).id;
    } catch (_) {
      tabId = 0;
    }
    await openCapturePage(tabId, false);
    setStatus('Painel de captura aberto.');
  });
});
