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