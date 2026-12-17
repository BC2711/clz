export function saveBlob(blob: Blob, fileName: string): void {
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

export function saveCsv(
  fileName: string,
  headers: string[],
  rows: (string | number)[][],
): void {
  const csv = [headers, ...rows]
    .map((row) =>
      row.map((value) => {
        const text = String(value)
        const safe = typeof value === 'string' && /^[\s]*[=+\-@]/.test(text)
          ? `'${text}`
          : text
        return `"${safe.replace(/"/g, '""')}"`
      }).join(','),
    )
    .join('\r\n')
  saveBlob(new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8' }), fileName)
}
