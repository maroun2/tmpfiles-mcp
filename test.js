#!/usr/bin/env node

import fetch from 'node-fetch';
import { readFile } from 'fs/promises';
import FormData from 'form-data';

async function testUpload(filePath) {
  console.log(`Testing upload of: ${filePath}`);

  try {
    // Read the file
    const fileBuffer = await readFile(filePath);
    console.log(`File read successfully, size: ${fileBuffer.length} bytes`);

    // Create form data
    const formData = new FormData();
    formData.append('file', fileBuffer, {
      filename: filePath.split('/').pop(),
    });

    console.log('Uploading to tmpfiles.org...');

    // Upload to tmpfiles.org
    const response = await fetch('https://tmpfiles.org/api/v1/upload', {
      method: 'POST',
      body: formData,
    });

    const result = await response.json();

    if (result.status === 'success') {
      console.log('\n✅ Upload successful!');
      console.log(`URL: ${result.data.url}`);
      console.log('\nNote: File will be deleted after 60 minutes.');
    } else {
      console.error('\n❌ Upload failed:', result);
    }
  } catch (error) {
    console.error('\n❌ Error:', error.message);
  }
}

// Get file path from command line argument
const filePath = process.argv[2];
if (!filePath) {
  console.error('Usage: node test.js <file_path>');
  process.exit(1);
}

testUpload(filePath);
