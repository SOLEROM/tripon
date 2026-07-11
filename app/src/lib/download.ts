/**
 * Hand a generated file to the user: the native share sheet where the
 * browser supports sharing files (reaches WhatsApp / AirDrop / Quick Share /
 * Files on phones), a plain download otherwise. Same pattern the hotel-sync
 * file fallback uses.
 */
export async function shareOrDownload(file: File): Promise<void> {
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: file.name })
      return
    } catch {
      return // user closed the share sheet — not an error
    }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = file.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
