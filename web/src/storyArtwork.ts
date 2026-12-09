import readingRoom from './assets/reading-room.jpg'
import redStories from './assets/red-stories.jpg'
import clearStories from './assets/clear-stories.jpg'
import floodFactory from './assets/puzzles/flood-factory.jpg'
import miningRadio from './assets/puzzles/mining-radio.jpg'
import ferryBench from './assets/puzzles/ferry-bench.jpg'
import brassKeys from './assets/puzzles/brass-keys.jpg'
import damTelephone from './assets/puzzles/dam-telephone.jpg'
import stampedLetter from './assets/puzzles/stamped-letter.jpg'
import emptyAuditorium from './assets/puzzles/empty-auditorium.jpg'
import theaterPiano from './assets/puzzles/theater-piano.jpg'
import lastFerryTicket from './assets/puzzles/last-ferry-ticket.jpg'
import auctionWindow from './assets/puzzles/auction-window.jpg'
import { coverUrl } from './media'

export { readingRoom }

// Seed IDs differ across installations. Use the published titles for the built-in covers.
const puzzleArtwork = new Map([
  ['【红汤】第七码牌', floodFactory],
  ['【红汤】三点十七分的点名', miningRadio],
  ['【红汤】有人的空靠背', ferryBench],
  ['【红汤】铜匙对不上三扇门', brassKeys],
  ['【红汤】第十二分钟的黑边', damTelephone],
  ['【清汤】双面盖过章的一封信', stampedLetter],
  ['【清汤】空会场里的十人份掌声', emptyAuditorium],
  ['【清汤】倒数第二格的钢琴', theaterPiano],
  ['【清汤】同时拿到最后一张票', lastFerryTicket],
  ['【清汤】黎明前卖掉的影子', auctionWindow],
])

export function storyGenre(title: string) {
  if (/^【红汤】/.test(title)) return '红汤'
  if (/^【清汤】/.test(title)) return '清汤'
  return null
}

export function storyArtwork(story: { id: number; title: string; hasCover?: boolean; source?: 'user' | 'system' }) {
  if (story.hasCover) return coverUrl(story.id)
  const artwork = story.source === 'user' ? undefined : puzzleArtwork.get(story.title)
  if (artwork) return artwork
  const genre = storyGenre(story.title)
  return genre === '红汤' ? redStories : genre === '清汤' ? clearStories : readingRoom
}
