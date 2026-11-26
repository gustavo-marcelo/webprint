'use strict';

import {
  sleep,
  validate,
  loadConfig,
  slugFromUrl,
  buildFilename
} from './shared.js';

const $ = (selector) => document.querySelector(selector);
const els = {};

let running = false;
let abortRequested = false;
let targetTabId = null;

function setStatus(message, isError = false) {
  els.status.textContent = message || '';
  els.status.className = isError ? 'error' : '';
}

function progress(text) {
  const stamp = new Date().toLocaleTimeString('pt-BR');
  const line = `[${stamp}] ${text}`;
  els.log.textContent += (els.log.textContent ? '\n' : '') + line;
  els.log.scrollTop = els.log.scrollHeight;
}

function setRunning(value) {
  running = value;
  els.btnStart.disabled = value;
  els.btnStop.disabled = !value;
}

function waitForDownload(downloadId, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (callback, value) => {
      if (settled) return;
      settled = true;
      chrome.downloads.onChanged.removeListener(onChanged);
      clearTimeout(timer);
      callback(value);
    };
    const onChanged = (delta) => {
      if (delta.id !== downloadId || !delta.state) return;
      if (delta.state.current === 'complete') {
        finish(resolve, true);
      } else if (delta.state.current === 'interrupted') {
        const reason = delta.error?.current || 'desconhecido';
        const message =
          reason === 'USER_CANCELED'
            ? 'Download cancelado. Desative "Perguntar onde salvar cada arquivo antes de baixar" em chrome://settings/downloads.'
            : `Download interrompido (${reason}).`;
        finish(reject, new Error(message));
      }
    };
    const timer = setTimeout(() => finish(resolve, true), timeoutMs);
    chrome.downloads.onChanged.addListener(onChanged);
  });
}

// Mede o maior elemento rolável: o documento ou um container com overflow-y: auto.
async function getMetrics(tabId) {
  const injections = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      const root = document.scrollingElement || document.documentElement;
      const candidates = [{ element: root, kind: 'documento' }];
      for (const element of document.querySelectorAll('*')) {
        const overflow = getComputedStyle(element).overflowY;
        if (!['auto', 'scroll', 'overlay'].includes(overflow)) continue;
        if (element.scrollHeight > element.clientHeight + 2) {
          candidates.push({ element, kind: 'elemento' });
        }
      }
      let best = candidates[0];
      for (const candidate of candidates) {
        if (candidate.element.scrollHeight > best.element.scrollHeight) best = candidate;
      }
      const element = best.element;
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollHeight: element.scrollHeight,
        viewportHeight: element.clientHeight || window.innerHeight,
        scrollY: element.scrollTop || window.scrollY || 0,
        targetKind: best.kind,
        targetName:
          best.kind === 'documento'
            ? '<documento>'
            : `${element.tagName.toLowerCase()}${element.id ? '#' + element.id : ''}`,
        devicePixelRatio: window.devicePixelRatio || 1,
        href: location.href,
        title: document.title
      };
    }
  });
  if (!injections?.length || !injections[0].result) {
    throw new Error('Não foi possível ler as métricas da aba ativa.');
  }
  return injections[0].result;
}

function scrollPage(tabId, top) {
  return chrome.scripting.executeScript({
    target: { tabId },
    func: (y) => {
      const root = document.scrollingElement || document.documentElement;
      const candidates = [{ element: root, kind: 'documento' }];
      for (const element of document.querySelectorAll('*')) {
        const overflow = getComputedStyle(element).overflowY;
        if (!['auto', 'scroll', 'overlay'].includes(overflow)) continue;
        if (element.scrollHeight > element.clientHeight + 2) {
          candidates.push({ element, kind: 'elemento' });
        }
      }
      let best = candidates[0];
      for (const candidate of candidates) {
        if (candidate.element.scrollHeight > best.element.scrollHeight) best = candidate;
      }
      const element = best.element;
      const rootBehavior = document.documentElement.style.scrollBehavior;
      const bodyBehavior = document.body ? document.body.style.scrollBehavior : '';
      document.documentElement.style.scrollBehavior = 'auto';
      if (document.body) document.body.style.scrollBehavior = 'auto';
      element.scrollTop = y;
      if (element === root || element === document.documentElement || element === document.body) {
        window.scrollTo(0, y);
      }
      document.documentElement.style.scrollBehavior = rootBehavior;
      if (document.body) document.body.style.scrollBehavior = bodyBehavior;
    },
    args: [top]
  });
}

async function preloadPass(tabId, captureCfg, metrics) {
  const steps = Math.max(1, Math.ceil(metrics.scrollHeight / metrics.viewportHeight));
  for (let i = 0; i <= steps; i++) {
    if (abortRequested) return;
    await scrollPage(tabId, i * metrics.viewportHeight);
    await sleep(Number(captureCfg.preloadStepMs) || 120);
  }
  await scrollPage(tabId, 0);
  await sleep(Number(captureCfg.settleMs) || 300);
}

async function runCapture(cfg, tab) {
  abortRequested = false;
  const original = await getMetrics(tab.id);
  const slug = slugFromUrl(tab.url);
  let captured = 0;

  progress(`Aba: ${tab.url}`);
  progress(`Slug: ${slug}`);

  try {
    if (cfg.capture?.preloadPass !== false) {
      await preloadPass(tab.id, cfg.capture || {}, original);
    }
    const metrics = await getMetrics(tab.id);
    const totalScreens = Math.max(1, Math.ceil(metrics.scrollHeight / metrics.viewportHeight));
    progress(
      `Área rolável: ${metrics.targetName} — ${metrics.scrollHeight}px / ` +
        `${metrics.viewportHeight}px = ${totalScreens} tela(s)`
    );

    const startAt = Number(cfg.output?.startAt) || 1;
    for (let screen = 0; screen < totalScreens; screen++) {
      if (abortRequested) break;

      const scrollY = screen * metrics.viewportHeight;
      await scrollPage(tab.id, scrollY);
      await sleep(Number(cfg.capture?.settleMs) || 300);

      const format = cfg.output?.format === 'jpeg' ? 'jpeg' : 'png';
      const dataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, {
        format,
        quality: 100
      });
      const filename = buildFilename(cfg, slug, startAt + screen);
      const downloadId = await chrome.downloads.download({
        url: dataUrl,
        filename,
        conflictAction: cfg.output?.conflictAction || 'overwrite',
        saveAs: false
      });
      await waitForDownload(downloadId);

      captured++;
      progress(`OK ${filename}`);
    }
  } finally {
    if (cfg.capture?.restoreScroll !== false) {
      try {
        await scrollPage(tab.id, original.scrollY);
      } catch (_) {
        // A aba pode ter sido fechada.
      }
    }
  }

  return { captured };
}

async function start() {
  if (running) return;
  if (!targetTabId) {
    setStatus('Abra a extensão a partir da aba que deseja capturar.', true);
    return;
  }

  let tab;
  try {
    tab = await chrome.tabs.get(targetTabId);
  } catch (_) {
    setStatus('A aba de origem foi fechada. Abra novamente a partir dela.', true);
    return;
  }
  if (!/^https?:\/\//i.test(tab.url || '')) {
    setStatus('A aba de origem não é uma página http:// ou https://.', true);
    return;
  }

  const cfg = await loadConfig();
  const errors = validate(cfg);
  if (errors.length) {
    setStatus(errors.join(' '), true);
    return;
  }

  // A aba de controle agora é a ativa; devolve o foco à aba capturada.
  await chrome.tabs.update(tab.id, { active: true });

  setRunning(true);
  els.log.textContent = '';
  setStatus('Capturando aba ativa...');
  try {
    const summary = await runCapture(cfg, tab);
    setStatus(`Concluído: ${summary.captured} imagem(ns).`);
  } catch (error) {
    setStatus(`Erro: ${String(error?.message || error)}`, true);
    progress(`Erro: ${String(error?.message || error)}`);
  } finally {
    setRunning(false);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  els.btnStart = $('#btnStart');
  els.btnStop = $('#btnStop');
  els.status = $('#status');
  els.log = $('#log');

  const params = new URLSearchParams(location.search);
  const rawId = params.get('tabId');
  targetTabId = rawId && Number.isFinite(Number(rawId)) ? Number(rawId) : null;

  els.btnStart.addEventListener('click', () => start());
  els.btnStop.addEventListener('click', () => {
    abortRequested = true;
    setStatus('Parando após a tela atual...');
  });

  if (params.get('autostart') === '1' && targetTabId) {
    start();
  }
});
