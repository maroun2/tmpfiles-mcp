import assert from 'node:assert/strict';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { allowedDirsFromEnv, uploadFile } from '../upload.js';

// A local stand-in for tmpfiles.org: nothing here reaches the network.
let server;
let base;
let dir;
let file;
let received = '';

before(async () => {
  dir = await mkdtemp(join(tmpdir(), 'tmpfiles-mcp-'));
  file = join(dir, 'note.txt');
  await writeFile(file, 'hello upload');
  server = createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      received = Buffer.concat(chunks).toString();
      if (req.url === '/hang') return;
      if (req.url === '/error') return res.writeHead(500).end('<h1>boom</h1>');
      if (req.url === '/html') return res.end('<h1>maintenance</h1>');
      if (req.url === '/rejected') return res.end('{"status":"error"}');
      res.end(JSON.stringify({ status: 'success', data: { url: 'https://tmpfiles.org/1/note.txt' } }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.closeAllConnections();
  server.close();
  await rm(dir, { recursive: true, force: true });
});

test('uploads the file and returns the link', async () => {
  assert.equal(await uploadFile(file, { url: base }), 'https://tmpfiles.org/1/note.txt');
  assert.match(received, /filename="note.txt"/);
  assert.match(received, /hello upload/);
});

test('reports HTTP errors, bad bodies, rejections and timeouts', async () => {
  await assert.rejects(uploadFile(file, { url: `${base}/error` }), /HTTP 500/);
  await assert.rejects(uploadFile(file, { url: `${base}/html` }), /non-JSON/);
  await assert.rejects(uploadFile(file, { url: `${base}/rejected` }), /rejected/);
  await assert.rejects(uploadFile(file, { url: `${base}/hang`, timeoutMs: 200 }), /timed out/);
});

test('refuses relative paths, directories and oversized files', async () => {
  await assert.rejects(uploadFile('note.txt', { url: base }), /absolute/);
  await assert.rejects(uploadFile(undefined, { url: base }), /absolute/);
  await assert.rejects(uploadFile(dir, { url: base }), /not a regular file/);
  await assert.rejects(uploadFile(file, { url: base, maxBytes: 3 }), /limit is 3/);
});

test('caps what it reads even when the reported size is smaller', {
  skip: !existsSync('/proc/version') && 'needs /proc',
}, async () => {
  // /proc files report size 0 but have content.
  await assert.rejects(uploadFile('/proc/version', { url: base, maxBytes: 3 }), /larger than the limit/);
});

test('TMPFILES_ALLOWED_DIRS confines uploads, symlinks included', async () => {
  const allowed = join(dir, 'shared');
  await mkdir(allowed);
  await writeFile(join(allowed, 'ok.txt'), 'ok');
  await symlink(file, join(allowed, 'escape.txt'));
  const allowedDirs = allowedDirsFromEnv({ TMPFILES_ALLOWED_DIRS: allowed });

  await uploadFile(join(allowed, 'ok.txt'), { url: base, allowedDirs });
  await assert.rejects(uploadFile(file, { url: base, allowedDirs }), /outside/);
  await assert.rejects(uploadFile(join(allowed, 'escape.txt'), { url: base, allowedDirs }), /outside/);
});

test('serves upload_file over MCP stdio', async (t) => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL('../index.js', import.meta.url))],
    env: { TMPFILES_API_URL: base },
    stderr: 'ignore',
  }));

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name), ['upload_file']);

  const ok = await client.callTool({ name: 'upload_file', arguments: { file_path: file } });
  assert.match(ok.content[0].text, /tmpfiles\.org\/1\/note\.txt/);

  const bad = await client.callTool({ name: 'upload_file', arguments: { file_path: 'relative' } });
  assert.equal(bad.isError, true);
});
