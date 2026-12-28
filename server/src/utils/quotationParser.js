import { HttpError, requireThat } from './http.js';

const maxBytes = 2_500_000;
const maxText = 24_000;
const mimeTypes = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain', 'text/csv']);

export async function parseQuotation(body, stored) {
  const { quotation_filename: filename, quotation_mime_type: mime, quotation_file_data: data, quotation_notes: notes } = body;
  requireThat(notes === undefined || typeof notes === 'string' && notes.length <= 2000 && !notes.includes('\0'),
    400, 'Quotation notes must be at most 2,000 characters');
  const summary = notes?.trim() ?? '';
  if (!stored && data === undefined && filename === undefined && mime === undefined) {
    return summary ? { quotation_extracted_text: summary } : {};
  }

  requireThat(typeof filename === 'string' && filename.trim() && filename.length <= 160 && !/[/\\\u0000-\u001f\u007f]/.test(filename),
    400, 'Quotation filename is invalid');
  requireThat(mimeTypes.has(mime), 415, 'Choose a PDF, JPEG, PNG, WebP, TXT, or CSV quotation');
  requireThat(!stored || mime === stored.object.mime_type, 400, 'Quotation type differs from the uploaded file');
  const bytes = stored?.bytes ?? inlineBytes(data, mime);
  requireThat(bytes.length <= maxBytes, 413, 'Quotation exceeds 2.5 MB');

  let text = '';
  if (mime === 'application/pdf') {
    requireThat(bytes.subarray(0, 5).toString() === '%PDF-', 415, 'The selected file is not a PDF');
    let parser;
    try {
      parser = await import('unpdf');
    } catch (error) {
      console.error('Quotation PDF parser could not load:', error.code ?? error.name);
      throw new HttpError(503, 'PDF quotation parsing is unavailable. Upload a text file or an image.');
    }
    let pdf;
    try {
      pdf = await parser.getDocumentProxy(new Uint8Array(bytes), { isEvalSupported: false, stopAtErrors: true, maxImageSize: 16_777_216 });
      requireThat(pdf.numPages <= 40, 422, 'Quotation PDFs must contain 40 pages or fewer');
      const result = await parser.extractText(pdf, { mergePages: true });
      text = result.text;
    } catch (error) {
      if (error instanceof HttpError) throw error;
      throw new HttpError(422, 'Unable to read this PDF. Choose an unlocked PDF or upload a scan as an image.');
    } finally {
      await pdf?.loadingTask.destroy();
    }
  } else if (mime.startsWith('text/')) {
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
    catch { throw new HttpError(422, 'Quotation text must use UTF-8 encoding'); }
    requireThat(!text.includes('\0'), 422, 'Quotation must contain plain text');
  } else {
    const jpeg = bytes.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]));
    const png = bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
    const webp = bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
    requireThat({ 'image/jpeg': jpeg, 'image/png': png, 'image/webp': webp }[mime], 415, 'The quotation image does not match its file type');
  }

  return {
    quotation_filename: filename.trim(), quotation_mime_type: mime,
    ...(stored ? { quotation_object: stored.object } : { quotation_file_data: data }),
    quotation_extracted_text: [text.replaceAll('\0', '').trim().slice(0, maxText - 2050), summary && 'Contractor notes: ' + summary]
      .filter(Boolean).join('\n\n') || null,
  };
}

function inlineBytes(data, mime) {
  const prefix = 'data:' + mime + ';base64,';
  requireThat(typeof data === 'string' && data.startsWith(prefix), 400, 'Quotation must be a matching base64 data URI');
  requireThat(data.length <= prefix.length + Math.ceil(maxBytes / 3) * 4, 413, 'Quotation exceeds 2.5 MB');
  const encoded = data.slice(prefix.length);
  const bytes = Buffer.from(encoded, 'base64');
  requireThat(bytes.length > 0 && bytes.toString('base64') === encoded, 400, 'Quotation base64 is invalid');
  requireThat(bytes.length <= maxBytes, 413, 'Quotation exceeds 2.5 MB');

  return bytes;
}
