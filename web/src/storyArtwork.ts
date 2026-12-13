import { coverUrl } from './media'

const artwork = import.meta.glob('./assets/optimized/*.webp', {
  eager: true, import: 'default',
}) as Record<string, string>

function asset(name: string, small: boolean) {
  return artwork['./assets/optimized/' + name + (small ? '-small.webp' : '.webp')]
}

export const readingRoom = asset('reading-room', false)

// Seed IDs differ across installations. Use the published titles for the built-in covers.
const puzzleArtwork = new Map([
  ['【红汤】第七码牌', 'flood-factory'],
  ['【红汤】三点十七分的点名', 'mining-radio'],
  ['【红汤】有人的空靠背', 'ferry-bench'],
  ['【红汤】铜匙对不上三扇门', 'brass-keys'],
  ['【红汤】第十二分钟的黑边', 'dam-telephone'],
  ['【清汤】双面盖过章的一封信', 'stamped-letter'],
  ['【清汤】空会场里的十人份掌声', 'empty-auditorium'],
  ['【清汤】倒数第二格的钢琴', 'theater-piano'],
  ['【清汤】同时拿到最后一张票', 'last-ferry-ticket'],
  ['【清汤】黎明前卖掉的影子', 'auction-window'],
])

export function storyGenre(title: string) {
  if (/^【红汤】/.test(title)) return '红汤'
  if (/^【清汤】/.test(title)) return '清汤'
  return null
}

export function storyArtwork(story: { id: number; title: string; hasCover?: boolean; source?: 'user' | 'system' }, small = false) {
  if (story.hasCover) return coverUrl(story.id) + (small ? '?size=small' : '?size=large')
  const artwork = story.source === 'user' ? undefined : puzzleArtwork.get(story.title)
  if (artwork) return asset(artwork, small)
  const genre = storyGenre(story.title)
  return asset(genre === '红汤' ? 'red-stories' : genre === '清汤' ? 'clear-stories' : 'reading-room', small)
}
