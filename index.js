#!/usr/bin/env node

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import fetch from 'node-fetch';
import { readFile } from 'fs/promises';
import FormData from 'form-data';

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
    const filePath = request.params.arguments.file_path;

    try {
      // Read the file
      const fileBuffer = await readFile(filePath);

      // Create form data
      const formData = new FormData();
      formData.append('file', fileBuffer, {
        filename: filePath.split('/').pop(),
      });

      // Upload to tmpfiles.org
      const response = await fetch('https://tmpfiles.org/api/v1/upload', {
        method: 'POST',
        body: formData,
      });

      const result = await response.json();

      if (result.status === 'success') {
        return {
          content: [
            {
              type: 'text',
              text: `File uploaded successfully!\n\n**Download link:** [${result.data.url}](${result.data.url})\n\nNote: This file will be automatically deleted after 60 minutes.`,
            },
          ],
        };
      } else {
        return {
          content: [
            {
              type: 'text',
              text: `Upload failed: ${JSON.stringify(result)}`,
            },
          ],
          isError: true,
        };
      }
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
