import fs from 'node:fs/promises';
import { PDFParse } from 'pdf-parse';

const TEXT_EXTENSIONS = new Set(['txt', 'md', 'csv', 'json', 'xml', 'log']);

export class ContentExtractionService {
  static async extract(filePath, extension) {
    const normalizedExtension = String(extension || '').toLowerCase().replace(/^\./, '');
    if (TEXT_EXTENSIONS.has(normalizedExtension)) {
      return fs.readFile(filePath, 'utf8');
    }
    if (normalizedExtension === 'pdf') {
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
