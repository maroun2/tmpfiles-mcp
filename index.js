#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { allowedDirsFromEnv, uploadFile } from './upload.js';

const server = new Server(
  {
    name: 'tmpfiles-mcp',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

// List available tools
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: 'upload_file',
        description: 'Upload a file to tmpfiles.org and get a temporary URL (files are deleted after 60 minutes). WARNING: Files are publicly accessible via direct links.',
        inputSchema: {
          type: 'object',
          properties: {
            file_path: {
              type: 'string',
              description: 'Absolute path to the file to upload',
            },
          },
          required: ['file_path'],
        },
      },
    ],
  };
});

// Handle tool calls
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  if (request.params.name === 'upload_file') {
    const filePath = request.params.arguments?.file_path;

    try {
      // TMPFILES_API_URL exists for the tests, which point it at a local stub.
      const url = await uploadFile(filePath, {
        allowedDirs: allowedDirsFromEnv(),
        url: process.env.TMPFILES_API_URL || undefined,
      });
      return {
        content: [
          {
            type: 'text',
            text: `File uploaded successfully!\n\n**Download link:** [${url}](${url})\n\nNote: This file will be automatically deleted after 60 minutes.`,
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: 'text',
            text: `Error uploading file: ${error.message}`,
          },
        ],
        isError: true,
      };
    }
  }

  return {
    content: [
      {
        type: 'text',
        text: `Unknown tool: ${request.params.name}`,
      },
    ],
    isError: true,
  };
});

// Start the server
async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('tmpfiles-mcp server running on stdio');
}

main().catch((error) => {
  console.error('Server error:', error);
  process.exit(1);
});
