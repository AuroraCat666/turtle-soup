import { createHash } from 'node:crypto'
import sharp from 'sharp'
import { GameError } from './game.js'

export function imageValue(value) {
  if (value === null || value === '') return null
  if (typeof value !== 'string' || value.length > 950_000) {
    throw new GameError(400, '单张图片不能超过 700 KB')
  }
  const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+=*)$/.exec(value)
  if (!match) throw new GameError(400, '请选择 PNG、JPEG 或 WebP 图片')
  const data = Buffer.from(match[2], 'base64')
  const checks = {
    png: () => data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')),
    jpeg: () => data.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')),
    webp: () => data.toString('ascii', 0, 4) === 'RIFF' && data.toString('ascii', 8, 12) === 'WEBP',
  }
  if (!checks[match[1]]()) throw new GameError(400, '图片内容与格式不符')
  return value
}

export function sendImage(res, dataUrl) {
  if (!dataUrl) return res.sendStatus(404)
  const separator = dataUrl.indexOf(',')
  res.type(dataUrl.slice(5, dataUrl.indexOf(';'))).send(Buffer.from(dataUrl.slice(separator + 1), 'base64'))
}
// Keep only bounded, reusable derivatives. The database remains the source of truth.
const variants = new Map()
const pending = new Map()
const budget = 16 * 1024 * 1024
let bytes = 0

async function resizeCover(key, dataUrl, small) {
  const source = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64')
  const result = await sharp(source, { limitInputPixels: 12_000_000 })
    .rotate().resize({ width: small ? 448 : 1024, withoutEnlargement: true })
    .webp({ quality: small ? 68 : 81 }).toBuffer()
  if (result.length >= source.length) return null
  while (bytes + result.length > budget && variants.size) {
    const oldest = variants.keys().next().value
    bytes -= variants.get(oldest).length
    variants.delete(oldest)
  }
  variants.set(key, result)
  bytes += result.length
  return result
}

export async function sendCover(res, dataUrl, size) {
  if (!dataUrl || (size !== 'small' && size !== 'large')) return sendImage(res, dataUrl)
  res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600')
  const key = size + createHash('sha256').update(dataUrl).digest('hex')
  let result = variants.get(key)
  if (!result) {
    if (!pending.has(key)) {
      if (pending.size >= 16) return sendImage(res, dataUrl)
      pending.set(key, resizeCover(key, dataUrl, size === 'small')
        .catch(() => null).finally(() => pending.delete(key)))
    }
    result = await pending.get(key)
  }
  if (!result) return sendImage(res, dataUrl)
  res.type('image/webp').send(result)
}
