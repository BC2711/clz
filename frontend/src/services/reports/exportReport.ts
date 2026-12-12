import type { ReportColumn } from '../../data/reportDefinitions'
import type { ReportRow } from '../../data/reportRows'

function safeFileName(value: string): string {
  return value
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  window.setTimeout(() => {
    link.remove()
    URL.revokeObjectURL(url)
  }, 1000)
}

function valueFor(row: ReportRow, key: string): string | number {
  const value = row[key as keyof ReportRow]
  return typeof value === 'string' || typeof value === 'number' ? value : ''
}

function csvCell(value: string | number): string {
  const text = String(value)
  const safeText =
    typeof value === 'string' && /^[=+\-@]/.test(value) ? `'${text}` : text
  return `"${safeText.replace(/"/g, '""')}"`
}

export function exportReportCsv(
  title: string,
  columns: ReportColumn[],
  rows: ReportRow[],
): void {
  const content = [
    columns.map((column) => csvCell(column.label)).join(','),
    ...rows.map((row) =>
      columns.map((column) => csvCell(valueFor(row, column.key))).join(','),
    ),
  ].join('\r\n')
  saveBlob(
    new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' }),
    `${safeFileName(title)}.csv`,
  )
}

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function columnName(index: number): string {
  let number = index + 1
  let name = ''
  while (number > 0) {
    const remainder = (number - 1) % 26
    name = String.fromCharCode(65 + remainder) + name
    number = Math.floor((number - 1) / 26)
  }
  return name
}

function worksheetCell(
  address: string,
  value: string | number,
): string {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return `<c r="${address}" t="n"><v>${value}</v></c>`
  }
  return `<c r="${address}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(String(value))}</t></is></c>`
}

export async function exportReportExcel(
  title: string,
  columns: ReportColumn[],
  rows: ReportRow[],
): Promise<void> {
  const { default: JSZip } = await import('jszip')
  const worksheetRows = [
    columns.map((column) => column.label),
    ...rows.map((row) =>
      columns.map((column) => valueFor(row, column.key)),
    ),
  ]
  const sheetName =
    title
      .replace(/[:*?]/g, ' ')
      .replaceAll('/', ' ')
      .replaceAll('\\', ' ')
      .replaceAll('[', ' ')
      .replaceAll(']', ' ')
      .slice(0, 31)
      .trim() || 'Report'
  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    ${worksheetRows
      .map(
        (row, rowIndex) =>
          `<row r="${rowIndex + 1}">${row
            .map((value, columnIndex) =>
              worksheetCell(
                `${columnName(columnIndex)}${rowIndex + 1}`,
                value,
              ),
            )
            .join('')}</row>`,
      )
      .join('')}
  </sheetData>
</worksheet>`
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="${xmlEscape(sheetName)}" sheetId="1" r:id="rId1"/></sheets>
</workbook>`
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`,
  )
  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`,
  )
  zip.file('xl/workbook.xml', workbookXml)
  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`,
  )
  zip.file('xl/worksheets/sheet1.xml', sheetXml)
  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType:
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  })
  saveBlob(blob, `${safeFileName(title)}.xlsx`)
}

export async function exportReportPdf(
  title: string,
  columns: ReportColumn[],
  rows: ReportRow[],
): Promise<void> {
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ])
  const document = new jsPDF({
    orientation: columns.length > 7 ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  })
  document.setFontSize(14)
  document.text(title, 14, 16)
  document.setFontSize(8)
  document.text(
    `Illustrative CLZ Stores report · ${new Date().toLocaleString()}`,
    14,
    22,
  )
  autoTable(document, {
    startY: 28,
    head: [columns.map((column) => column.label)],
    body: rows.map((row) =>
      columns.map((column) => String(valueFor(row, column.key))),
    ),
    styles: { fontSize: columns.length > 7 ? 6.5 : 8, cellPadding: 2 },
    headStyles: { fillColor: [39, 82, 54] },
    margin: { left: 12, right: 12 },
  })
  document.save(`${safeFileName(title)}.pdf`)
}
