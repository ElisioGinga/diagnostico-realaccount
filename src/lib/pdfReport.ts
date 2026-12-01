import { jsPDF } from 'jspdf';
import { REAL_ACCOUNT_CONTACT, STEPS } from '../data/questionnaire.ts';

export interface GeneratedLeadPdf {
  blob: Blob;
  filename: string;
  download: () => void;
}

function formatPdfValue(raw: string | string[] | undefined): string {
  if (Array.isArray(raw)) {
    return raw.join(', ').trim();
  }
  return (raw ?? '').trim();
}

export function buildLeadReportPdf(
  referenceId: string,
  values: Record<string, string | string[]>,
  isFieldVisible: (fieldName: string) => boolean
): GeneratedLeadPdf {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const footerY = pageHeight - 11;

  const drawFooter = (pageNum: number, totalPages: number) => {
    doc.setDrawColor(217, 226, 238);
    doc.setLineWidth(0.3);
    doc.line(marginX, footerY - 4, pageWidth - marginX, footerY - 4);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(81, 98, 120);
    doc.text(
      `Real Account · ${REAL_ACCOUNT_CONTACT.email} · ${REAL_ACCOUNT_CONTACT.whatsappDisplay}`,
      marginX,
      footerY
    );
    doc.text(`Página ${pageNum} de ${totalPages}`, pageWidth - marginX, footerY, {
      align: 'right',
    });
  };

  // Cabeçalho institucional
  doc.setFillColor(11, 31, 58); // #0b1f3a
  doc.rect(0, 0, pageWidth, 34, 'F');

  doc.setFillColor(15, 157, 118); // #0f9d76
  doc.rect(0, 34, pageWidth, 1.8, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('Real Account', marginX, 14);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(207, 224, 242);
  doc.text('Relatório de Diagnóstico Inicial de Empresa', marginX, 21);

  const dateText = new Intl.DateTimeFormat('pt-PT', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date());

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(78, 224, 180);
  doc.text(`Ref.: ${referenceId}`, pageWidth - marginX, 14, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(207, 224, 242);
  doc.text(`Emitido em ${dateText}`, pageWidth - marginX, 21, { align: 'right' });

  let y = 44;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > pageHeight - 20) {
      doc.addPage();
      y = 18;
    }
  };

  // Secções do questionário (passos 1 a 5)
  STEPS.slice(0, -1).forEach((step, idx) => {
    const answeredFields = step.f.filter(
      (f) => isFieldVisible(f.n) && formatPdfValue(values[f.n]).length > 0
    );
    if (!answeredFields.length) return;

    ensureSpace(16);

    // Barra da secção
    doc.setFillColor(232, 247, 242); // #e8f7f2
    doc.roundedRect(marginX, y, contentWidth, 8, 1.5, 1.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(11, 122, 92); // #0b7a5c
    doc.text(`${idx + 1}. ${step.t}`, marginX + 3.5, y + 5.5);
    y += 12;

    for (const field of answeredFields) {
      const answer = formatPdfValue(values[field.n]);
      const labelLines = doc.splitTextToSize(field.l, contentWidth);
      const valueLines = doc.splitTextToSize(answer, contentWidth - 2);
      const blockHeight = labelLines.length * 4.2 + valueLines.length * 4.8 + 4.5;

      ensureSpace(blockHeight);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(81, 98, 120);
      doc.text(labelLines, marginX, y);
      y += labelLines.length * 4.2 + 0.8;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(10);
      doc.setTextColor(11, 31, 58);
      doc.text(valueLines, marginX + 1.5, y);
      y += valueLines.length * 4.8 + 1.5;

      doc.setDrawColor(238, 242, 247);
      doc.setLineWidth(0.25);
      doc.line(marginX, y, pageWidth - marginX, y);
      y += 3.5;
    }

    y += 3;
  });

  // Consentimento
  ensureSpace(18);
  doc.setFillColor(248, 250, 253);
  doc.setDrawColor(217, 226, 238);
  doc.roundedRect(marginX, y, contentWidth, 14, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(11, 31, 58);
  doc.text('Consentimento (Lei n.º 22/11, de 17 de Junho)', marginX + 3.5, y + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(81, 98, 120);
  doc.text(
    'Autorizado pelo declarante para análise do pedido e contacto pela Real Account.',
    marginX + 3.5,
    y + 10.2
  );

  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    drawFooter(p, totalPages);
  }

  const safeRef = referenceId.replace(/[^A-Z0-9-]/gi, '') || 'RealAccount';
  const filename = `Relatorio-RealAccount-${safeRef}.pdf`;
  const blob = doc.output('blob');

  return {
    blob,
    filename,
    download: () => {
      doc.save(filename);
    },
  };
}
