'use strict';

export const STORAGE_KEY = 'webprint.activetab.config';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const OUTPUT_FIELDS = ['folder', 'format', 'sequenceDigits', 'startAt', 'conflictAction'];
const CAPTURE_FIELDS = ['settleMs', 'preloadPass', 'preloadStepMs', 'restoreScroll'];

export async function loadDefaults() {
  const response = await fetch(chrome.runtime.getURL('config.json'));
  if (!response.ok) throw new Error(`Falha ao ler config.json (${response.status})`);
  return response.json();
}

// Descarta campos antigos/desconhecidos (como o índice) e completa o que faltar.
export function normalizeConfig(cfg, defaults) {
  const output = {};
  const capture = {};
  for (const key of OUTPUT_FIELDS) output[key] = cfg?.output?.[key] ?? defaults.output[key];
  for (const key of CAPTURE_FIELDS) capture[key] = cfg?.capture?.[key] ?? defaults.capture[key];
  return { output, capture };
}

export async function loadConfig() {
  const defaults = await loadDefaults();
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeConfig(stored[STORAGE_KEY], defaults);
}

export function validate(cfg) {
  const errors = [];
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) {
    return ['Configuração inválida.'];
  }
  if (!String(cfg.output?.folder ?? '').trim()) {
    errors.push('Pasta de saída não pode ficar vazia.');
  }
  if (cfg.output?.format && !['png', 'jpeg'].includes(cfg.output.format)) {
    errors.push('Formato deve ser PNG ou JPEG.');
  }
  if (cfg.output?.conflictAction && !['overwrite', 'uniquify'].includes(cfg.output.conflictAction)) {
    errors.push('Arquivos repetidos: escolha Substituir ou Manter ambos.');
  }
  const digits = Number(cfg.output?.sequenceDigits ?? 3);
  if (!Number.isInteger(digits) || digits < 1 || digits > 6) {
    errors.push('Dígitos do sequencial devem ser um inteiro entre 1 e 6.');
  }
  const startAt = Number(cfg.output?.startAt ?? 1);
  if (!Number.isInteger(startAt) || startAt < 1) {
    errors.push('Número inicial deve ser um inteiro maior ou igual a 1.');
  }
  const settle = Number(cfg.capture?.settleMs ?? 300);
  if (!Number.isFinite(settle) || settle < 0 || settle > 5000) {
    errors.push('Espera após a rolagem deve estar entre 0 e 5000 ms.');
  }
  const step = Number(cfg.capture?.preloadStepMs ?? 120);
  if (!Number.isFinite(step) || step < 0 || step > 5000) {
    errors.push('Espera entre passos da pré-carga deve estar entre 0 e 5000 ms.');
  }
  return errors;
}

export function slugify(value) {
  const slug = String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'pagina';
}

export function slugFromUrl(url) {
  try {
    const parsed = new URL(url);
    const parts = decodeURIComponent(parsed.pathname).split('/').filter(Boolean);
    return parts.length ? slugify(parts.join('-')) : 'home';
  } catch (_) {
    return 'pagina';
  }
}

export function safeFolder(value) {
  const segments = String(value || 'webprint-capturas')
    .replace(/\\/g, '/')
    .split('/')
    .map((part) => part.replace(/[^a-zA-Z0-9._-]/g, '-'))
    .filter(Boolean);
  return segments.join('/') || 'webprint-capturas';
}

export function pad(value, digits) {
  return String(value).padStart(digits, '0');
}

export function buildFilename(cfg, slug, sequence) {
  const folder = safeFolder(cfg.output?.folder);
  const digits = Number(cfg.output?.sequenceDigits ?? 3);
  const extension = cfg.output?.format === 'jpeg' ? 'jpg' : 'png';
  return `${folder}/${slug}_${pad(sequence, digits)}.${extension}`;
}
