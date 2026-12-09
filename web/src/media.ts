export function coverUrl(id: number) { return '/api/puzzles/' + id + '/cover' }
export function playerImage(id: string, kind: 'avatar' | 'background') {
  return '/api/player/people/' + encodeURIComponent(id) + '/' + kind
}

export async function preparePhoto(file: File, maxSide: number) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 8_000_000) {
    throw new Error('请选择 8 MB 以内的 PNG、JPEG 或 WebP 图片')
  }
  const bitmap = await createImageBitmap(file)
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('无法处理图片')
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/webp', .79)
  } finally { bitmap.close() }
}