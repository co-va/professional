import ExcelJS from 'exceljs';
import PDFDocument from 'pdfkit';
import { existsSync } from 'node:fs';

const FONT = ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf','/usr/share/fonts/ttf-dejavu/DejaVuSans.ttf','/usr/share/fonts/TTF/DejaVuSans.ttf'].find(existsSync);
const COLUMN_TITLES = ['Артикул', 'Наименование', 'Количество, шт.'];
function documentNumber(order) {
  return typeof order.displayNumber==='string'&&/^\d+(?:-\d{2,}){0,2}$/.test(order.displayNumber)
    ?order.displayNumber:String(order.orderId||'').replaceAll('-', '').slice(0, 12).toUpperCase();
}

export async function excel(order) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Заказ');
    sheet.columns = [
      { header: COLUMN_TITLES[0], key: 'article', width: 22 },
      { header: COLUMN_TITLES[1], key: 'name', width: 43 },
      { header: COLUMN_TITLES[2], key: 'packages', width: 20 },
    ];
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.autoFilter = 'A1:C1';
    const header = sheet.getRow(1);
    header.font = { bold: true };
    header.alignment = { vertical: 'middle' };
    header.height = 26;
    for (const line of order.lines) {
      // Empty sku/name = genuinely empty cell, never '—' or inventory ID.
      const row = sheet.addRow({
        article: line.article || null,
        name: line.name || null,
        packages: line.packages,
      });
      row.getCell(3).numFmt = '0';
      row.alignment = { vertical: 'top', wrapText: true };
    }
    return Buffer.from(await workbook.xlsx.writeBuffer());
  }

export async function pdf(order) {
    const doc = new PDFDocument({ size: 'A4', margin: 42, info: {
      Title: 'Заказ № ' + documentNumber(order),
    } });
    const parts = [];
    const completed = new Promise((resolve, reject) => {
      doc.on('data', (part) => parts.push(part));
      doc.on('end', () => resolve(Buffer.concat(parts)));
      doc.on('error', reject);
    });
    doc.font(FONT);
    const left = 42, usable = doc.page.width - 84;
    const colArticle = 127, colQuantity = 82, colName = usable - colArticle - colQuantity;
    const renderHeader = (y) => {
      doc.fillColor('#444444').fontSize(10);
      doc.text(COLUMN_TITLES[0], left + 5, y + 6, { width: colArticle - 10 });
      doc.text(COLUMN_TITLES[1], left + colArticle + 5, y + 6, { width: colName - 10 });
      doc.text(COLUMN_TITLES[2], left + colArticle + colName + 5, y + 6, { width: colQuantity - 10, align: 'right' });
      doc.moveTo(left, y + 28).lineTo(left + usable, y + 28).lineWidth(0.8).strokeColor('#888888').stroke();
      return y + 32;
    };
    doc.fillColor('#111111').fontSize(15).text('Заказ № ' + documentNumber(order), left, 46);
    const total = order.lines.reduce((acc, line) => acc + line.packages, 0);
    doc.fontSize(10).fillColor('#555555').text(
      new Date(order.createdAt).toLocaleDateString('ru-RU')
        + ' · Всего ' + total + ' шт.', left, 76,
    );
    let y = renderHeader(109);
    for (const line of order.lines) {
      doc.fontSize(10);
      const articleHeight = doc.heightOfString(line.article, { width: colArticle - 10 });
      const nameHeight = doc.heightOfString(line.name, { width: colName - 10 });
      const height = Math.max(29, Math.ceil(Math.max(articleHeight, nameHeight)) + 13);
      if (y + height > doc.page.height - 48) {
        doc.addPage();
        doc.font(FONT);
        y = renderHeader(44);
      }
      doc.fillColor('#222222').fontSize(10);
      if (line.article) doc.text(line.article, left + 5, y + 5, { width: colArticle - 10 });
      if (line.name) doc.text(line.name, left + colArticle + 5, y + 5, { width: colName - 10 });
      doc.text(String(line.packages), left + colArticle + colName + 5, y + 5, {
        width: colQuantity - 10, align: 'right',
      });
      y += height;
      doc.moveTo(left, y).lineTo(left + usable, y).lineWidth(0.4).strokeColor('#D1D1D1').stroke();
    }
    doc.end();
    return completed;
  }
