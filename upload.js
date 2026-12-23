import { readFile, realpath, stat } from 'node:fs/promises';
import { basename, delimiter, isAbsolute, sep } from 'node:path';

export const UPLOAD_URL = 'https://tmpfiles.org/api/v1/upload';
export const MAX_BYTES = 100 * 1024 * 1024; // tmpfiles.org limit
export const TIMEOUT_MS = 120_000;

/** Directories uploads are restricted to; empty means no restriction. */
export function allowedDirsFromEnv(env = process.env) {
  return (env.TMPFILES_ALLOWED_DIRS ?? '').split(delimiter).filter(Boolean);
}

async function checkFile(filePath, allowedDirs, maxBytes) {
  if (typeof filePath !== 'string' || !isAbsolute(filePath)) {
    throw new Error('file_path must be an absolute path');
  }
  // Resolve symlinks first, so a link inside an allowed directory cannot point outside it.
  const real = await realpath(filePath);
  if (allowedDirs.length > 0) {
    const roots = await Promise.all(allowedDirs.map((dir) => realpath(dir)));
    if (!roots.some((root) => real.startsWith(root.endsWith(sep) ? root : root + sep))) {
      throw new Error('file_path is outside TMPFILES_ALLOWED_DIRS');
    }
  }
  const info = await stat(real);
  if (!info.isFile()) {
    throw new Error('file_path is not a regular file');
  }
  if (info.size > maxBytes) {
    throw new Error(`file is ${info.size} bytes, the limit is ${maxBytes}`);
  }
  return real;
}

/** Upload one file and return its public tmpfiles.org URL. */
export async function uploadFile(filePath, {
  allowedDirs = [],
  url = UPLOAD_URL,
  timeoutMs = TIMEOUT_MS,
  maxBytes = MAX_BYTES,
} = {}) {
  const real = await checkFile(filePath, allowedDirs, maxBytes);
  const form = new FormData();
  form.append('file', new Blob([await readFile(real)]), basename(filePath));

  let response;
  let body;
  try {
    response = await fetch(url, { method: 'POST', body: form, signal: AbortSignal.timeout(timeoutMs) });
    body = await response.text();
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new Error(`upload timed out after ${timeoutMs} ms`);
    }
    throw new Error(`upload request failed: ${error.cause?.message ?? error.message}`);
  }
  if (!response.ok) {
    throw new Error(`tmpfiles.org returned HTTP ${response.status}: ${body.slice(0, 200)}`);
  }

  let result;
  try {
    result = JSON.parse(body);
  } catch {
    throw new Error(`tmpfiles.org returned a non-JSON response: ${body.slice(0, 200)}`);
  }
  if (result?.status !== 'success' || typeof result.data?.url !== 'string') {
    throw new Error(`upload rejected: ${body.slice(0, 200)}`);
  }
  return result.data.url;
}
