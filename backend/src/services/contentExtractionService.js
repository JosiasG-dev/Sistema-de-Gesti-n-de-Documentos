import fs from 'node:fs/promises';
import { PDFParse } from 'pdf-parse';

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'csv', 'json', 'xml', 'log']);
const MAX_TEXT_EXTRACT_BYTES = 2 * 1024 * 1024; // 2 MB cap keeps RAM bounded on up to 500 MB uploads
const MAX_PDF_EXTRACT_BYTES = 50 * 1024 * 1024; // Skip full in-memory PDF parsing above 50 MB

async function readFileHeadUtf8(filePath, maxBytes) {
  const handle = await fs.open(filePath, 'r');
  try {
    const stat = await handle.stat();
    const bytesToRead = Math.min(stat.size, maxBytes);
    if (bytesToRead <= 0) return '';
    const buffer = Buffer.allocUnsafe(bytesToRead);
    const { bytesRead } = await handle.read(buffer, 0, bytesToRead, 0);
    return buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await handle.close();
  }
}

export class ContentExtractionService {
  static async extract(filePath, extension) {
    const normalizedExtension = String(extension || '').toLowerCase().replace(/^\./, '');
    if (TEXT_EXTENSIONS.has(normalizedExtension)) {
      return readFileHeadUtf8(filePath, MAX_TEXT_EXTRACT_BYTES);
    }
    if (normalizedExtension === 'pdf') {
      const stat = await fs.stat(filePath);
      if (stat.size > MAX_PDF_EXTRACT_BYTES) {
        return '';
      }
      const parser = new PDFParse({ data: await fs.readFile(filePath) });
      try {
        const result = await parser.getText();
        return result.text || '';
      } finally {
        await parser.destroy();
      }
    }
    return '';
  }
}
