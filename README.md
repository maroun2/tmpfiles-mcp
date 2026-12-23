# tmpfiles-mcp

Model Context Protocol (MCP) server for tmpfiles.org temporary file uploads.

## Features

- Upload files to tmpfiles.org via MCP
- Files are automatically deleted after 60 minutes
- Simple integration with Claude Desktop and other MCP clients

## Installation

Needs Node.js 18+.

```bash
git clone https://github.com/maroun2/tmpfiles-mcp.git
cd tmpfiles-mcp
npm ci
```

## Usage

### With Claude Code

```bash
claude mcp add tmpfiles -- node /path/to/tmpfiles-mcp/index.js
```

### With Claude Desktop

Add to your Claude Desktop config:

**macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "tmpfiles": {
      "command": "node",
      "args": ["/path/to/tmpfiles-mcp/index.js"]
    }
  }
}
```

### Available Tools

- `upload_file` (`file_path`): upload a file and get a temporary URL. `file_path` must be an
  absolute path to a regular file of at most 100 MB. An upload gives up after 2 minutes.

## Security Notice

⚠️ **Warning**: Files uploaded to tmpfiles.org are publicly accessible via direct links. Do not upload sensitive or confidential files.

- Files are deleted after 60 minutes
- Anyone with the link can access the file
- No encryption or access controls

By default the server can upload **any file your user account can read**, so a prompt-injected
agent could publish a key or a `.env` file. Restrict it to the directories you share from
(separated by `:`, or `;` on Windows):

```json
{
  "mcpServers": {
    "tmpfiles": {
      "command": "node",
      "args": ["/path/to/tmpfiles-mcp/index.js"],
      "env": { "TMPFILES_ALLOWED_DIRS": "/home/me/share" }
    }
  }
}
```

Symlinks are resolved before the check.

## Development

```bash
npm test
```

The tests use a local stub server and never contact tmpfiles.org.

## License

[MIT](LICENSE)
