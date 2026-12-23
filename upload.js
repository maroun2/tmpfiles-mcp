import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { basename, delimiter, isAbsolute, sep } from 'node:path';

export const UPLOAD_URL = 'https://tmpfiles.org/api/v1/upload';
export const MAX_BYTES = 100 * 1024 * 1024; // tmpfiles.org limit
export const TIMEOUT_MS = 120_000;

/** Directories uploads are restricted to; empty means no restriction. */
export function allowedDirsFromEnv(env = process.env) {
  return (env.TMPFILES_ALLOWED_DIRS ?? '').split(delimiter).filter(Boolean);
}

async function readChecked(filePath, allowedDirs, maxBytes) {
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
  // Check and read one open file, so it cannot be swapped in between. O_NOFOLLOW
  // refuses a link put there after realpath; O_NONBLOCK keeps a pipe from hanging.
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(real, flags);
  try {
    const info = await handle.stat();
    if (!info.isFile()) {
      throw new Error('file_path is not a regular file');
    }
    if (info.size > maxBytes) {
      throw new Error(`file is ${info.size} bytes, the limit is ${maxBytes}`);
    }
    // The reported size can be stale (growing file) or zero (/proc), so cap the read too.
    const chunks = [];
    const buffer = Buffer.alloc(1 << 16);
    let total = 0;
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > maxBytes) {
        throw new Error(`file is larger than the limit of ${maxBytes} bytes`);
      }
      chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }
    return new Blob(chunks);
  } finally {
    await handle.close();
  }
}

/** Upload one file and return its public tmpfiles.org URL. */
export async function uploadFile(filePath, {
  allowedDirs = [],
  url = UPLOAD_URL,
  timeoutMs = TIMEOUT_MS,
  maxBytes = MAX_BYTES,
} = {}) {
  const blob = await readChecked(filePath, allowedDirs, maxBytes);
  const form = new FormData();
  form.append('file', blob, basename(filePath));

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
