import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';
import type {
  CalendarExportProvider,
  CalendarExportParams,
  CalendarExportResult,
} from './calendar-export-provider.interface.js';

const WIN_ANSI_REPLACEMENTS: Record<string, string> = {
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u2022': '*',
  '\u2026': '...',
  '\u00A0': ' ',
  '\u2192': '->',
  '\u2190': '<-',
};

/**
 * Normalizes and strips characters outside WinAnsi / printable Latin-1 so StandardFonts.Helvetica
 * never throws `WinAnsi cannot encode ...` on user-supplied titles, locations, or descriptions.
 */
export function sanitizePdfText(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }

  let out = '';
  for (const ch of raw.replace(/[\r\n\t]+/g, ' ')) {
    const mapped = WIN_ANSI_REPLACEMENTS[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0);
    if (code === undefined) {
      continue;
    }
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) {
      out += ch;
    }
  }
  return out.replace(/\s+/g, ' ').trim();
}

function fitPdfTextToWidth(
  raw: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string {
  const clean = sanitizePdfText(raw);
  if (!clean) {
    return '';
  }
  if (font.widthOfTextAtSize(clean, fontSize) <= maxWidth) {
    return clean;
  }
  const ellipsis = '...';
  let truncated = clean;
  while (truncated.length > 1) {
    truncated = truncated.slice(0, -1).trimEnd();
    const candidate = `${truncated}${ellipsis}`;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      return candidate;
    }
  }
  return ellipsis;
}

export class PdfCalendarExportProvider implements CalendarExportProvider {
  readonly supportedFormat = 'PDF' as const;

  async exportCalendar(params: CalendarExportParams): Promise<CalendarExportResult> {
    const { calendar, events, title, academicYear, countryName } = params;

    const pdfDoc = await PDFDocument.create();
    const helveticaBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const helvetica = await pdfDoc.embedFont(StandardFonts.Helvetica);

    const pageWidth = 595.28;
    const pageHeight = 841.89;
    const margin = 50;
    const contentWidth = pageWidth - margin * 2;

    let page = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - margin;

    // Helper to start a new page
    const checkPageBreak = (neededHeight: number) => {
      if (y - neededHeight < margin + 40) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        y = pageHeight - margin;
        return true;
      }
      return false;
    };

    // 1. Header Banner
    const rawTitle = title || calendar.name || 'ElimuPin Personal Term Calendar';
    const safeDocTitle = fitPdfTextToWidth(rawTitle, helveticaBold, 20, contentWidth) || 'ElimuPin Personal Term Calendar';
    page.drawText(safeDocTitle, {
      x: margin,
      y,
      size: 20,
      font: helveticaBold,
      color: rgb(0.08, 0.22, 0.38), // dark navy
    });
    y -= 24;

    // Subtitle / Scope details
    const subtitleParts: string[] = [];
    if (academicYear || calendar.academicYear) {
      subtitleParts.push(`Academic Year: ${sanitizePdfText(academicYear || calendar.academicYear)}`);
    }
    if (countryName) {
      subtitleParts.push(`Country: ${sanitizePdfText(countryName)}`);
    }
    subtitleParts.push(`Scope: ${sanitizePdfText(calendar.calendarScope)}`);
    subtitleParts.push(`Generated: ${new Date().toISOString().split('T')[0]}`);

    const subtitleText = fitPdfTextToWidth(
      subtitleParts.join('  |  '),
      helvetica,
      10,
      contentWidth,
    );
    page.drawText(subtitleText, {
      x: margin,
      y,
      size: 10,
      font: helvetica,
      color: rgb(0.4, 0.45, 0.5),
    });
    y -= 15;

    // Horizontal divider
    page.drawLine({
      start: { x: margin, y },
      end: { x: pageWidth - margin, y },
      thickness: 1,
      color: rgb(0.85, 0.88, 0.92),
    });
    y -= 25;

    // 2. Separate events into Official and Personal
    const officialEvents = events.filter((e) => e.sourceType === 'OFFICIAL');
    const personalEvents = events.filter((e) => e.sourceType !== 'OFFICIAL');

    const renderEventSection = (sectionTitle: string, sectionEvents: typeof events) => {
      checkPageBreak(50);

      // Section Header
      page.drawText(sanitizePdfText(`${sectionTitle} (${sectionEvents.length})`), {
        x: margin,
        y,
        size: 14,
        font: helveticaBold,
        color: rgb(0.12, 0.15, 0.18),
      });
      y -= 18;

      if (sectionEvents.length === 0) {
        page.drawText('No scheduled events in this category.', {
          x: margin + 10,
          y,
          size: 10,
          font: helvetica,
          color: rgb(0.5, 0.5, 0.5),
        });
        y -= 20;
        return;
      }

      // Table Header
      checkPageBreak(25);
      page.drawRectangle({
        x: margin,
        y: y - 4,
        width: contentWidth,
        height: 18,
        color: rgb(0.94, 0.96, 0.98),
      });

      page.drawText('DATE', { x: margin + 8, y, size: 9, font: helveticaBold, color: rgb(0.3, 0.35, 0.4) });
      page.drawText('TYPE', { x: margin + 115, y, size: 9, font: helveticaBold, color: rgb(0.3, 0.35, 0.4) });
      page.drawText('EVENT TITLE', { x: margin + 195, y, size: 9, font: helveticaBold, color: rgb(0.3, 0.35, 0.4) });
      page.drawText('LOCATION / DETAILS', { x: margin + 370, y, size: 9, font: helveticaBold, color: rgb(0.3, 0.35, 0.4) });
      y -= 20;

      // Event rows
      for (const ev of sectionEvents) {
        checkPageBreak(22);

        // Date text
        const dateStr = ev.endDate && ev.endDate !== ev.startDate
          ? `${ev.startDate} to ${ev.endDate}`
          : ev.startDate;

        page.drawText(fitPdfTextToWidth(dateStr, helveticaBold, 8, 102), {
          x: margin + 8,
          y,
          size: 8,
          font: helveticaBold,
          color: rgb(0.15, 0.2, 0.25),
        });

        // Type
        const typeStr = fitPdfTextToWidth(
          ev.eventTypeName || ev.eventTypeSlug || 'Event',
          helvetica,
          8.5,
          75,
        );
        page.drawText(typeStr, {
          x: margin + 115,
          y,
          size: 8.5,
          font: helvetica,
          color: rgb(0.25, 0.3, 0.35),
        });

        // Title
        const titleStr = fitPdfTextToWidth(ev.title, helveticaBold, 8.5, 168) || 'Scheduled Event';
        page.drawText(titleStr, {
          x: margin + 195,
          y,
          size: 8.5,
          font: helveticaBold,
          color: ev.sourceType === 'OFFICIAL' ? rgb(0.08, 0.35, 0.65) : rgb(0.1, 0.1, 0.1),
        });

        // Location / Time
        const detailParts: string[] = [];
        if (!ev.allDay && ev.startTime) {
          const startLabel = ev.startTime.slice(0, 5);
          const endLabel = ev.endTime ? ev.endTime.slice(0, 5) : '';
          detailParts.push(`${startLabel}${endLabel ? `-${endLabel}` : ''}`);
        }
        if (ev.location) {
          detailParts.push(ev.location);
        }
        const detailStr = detailParts.join(' | ') || (ev.allDay ? 'All Day' : '-');
        const truncDetail = fitPdfTextToWidth(detailStr, helvetica, 8.5, contentWidth - 375) || '-';

        page.drawText(truncDetail, {
          x: margin + 370,
          y,
          size: 8.5,
          font: helvetica,
          color: rgb(0.4, 0.45, 0.5),
        });

        // Row underline
        y -= 5;
        page.drawLine({
          start: { x: margin, y },
          end: { x: pageWidth - margin, y },
          thickness: 0.5,
          color: rgb(0.9, 0.92, 0.94),
        });
        y -= 14;
      }

      y -= 15;
    };

    // Render Official Events
    renderEventSection('Official Academic Dates', officialEvents);

    // Render Personal / School Events
    if (personalEvents.length > 0 || calendar.calendarScope !== 'OFFICIAL') {
      renderEventSection('Personal & Custom Events', personalEvents);
    }

    // Add page numbers
    const totalPages = pdfDoc.getPageCount();
    for (let i = 0; i < totalPages; i++) {
      const p = pdfDoc.getPage(i);
      p.drawText(`Page ${i + 1} of ${totalPages} - ElimuPin Academic Calendar`, {
        x: margin,
        y: 25,
        size: 8,
        font: helvetica,
        color: rgb(0.55, 0.6, 0.65),
      });
    }

    const pdfBytes = await pdfDoc.save();
    const buffer = Buffer.from(pdfBytes);
    const sanitizedBase = sanitizePdfText(rawTitle)
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .toLowerCase();
    const sanitizedTitle = sanitizedBase || 'elimupin_calendar';
    const filename = `${sanitizedTitle}-${new Date().toISOString().split('T')[0]}.pdf`;

    return {
      buffer,
      contentType: 'application/pdf',
      filename,
      metadata: {
        calendarId: calendar.id,
        calendarScope: calendar.calendarScope,
        eventCount: String(events.length),
        generatedAt: new Date().toISOString(),
      },
    };
  }
}
