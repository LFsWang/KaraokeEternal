import { describe, it, expect } from 'vitest'
import { searchSongs, SearchableSongs } from './songSearch.js'

const songs: SearchableSongs = {
  result: [1, 2, 3],
  entities: {
    1: { title: 'God knows...', folder: 'GUMI' },
    2: { title: 'READY STEADY GO', folder: 'Anime' },
    3: { title: 'melt', folder: 'Vocaloid' },
  },
}

// queries are pre-lowercased upstream (getFilterStr), but case-insensitivity
// is a design invariant of the searcher itself, so test raw-cased terms too
describe('searchSongs', () => {
  it('matches titles case-insensitively', () => {
    for (const term of ['ready', 'READY', 'Ready']) {
      expect(searchSongs(songs, term).result).toEqual([2])
    }
  })

  it('matches folder labels case-insensitively and reports the match range', () => {
    for (const term of ['gumi', 'GUMI', 'Gumi']) {
      const { result, folderMatches } = searchSongs(songs, term)

      expect(result).toEqual([1])
      expect(folderMatches[1]).toEqual({ index: 0, length: 4 })
    }
  })

  it('reports no folder match when the title is what matched', () => {
    const { result, folderMatches } = searchSongs(songs, 'melt')

    expect(result).toEqual([3])
    expect(folderMatches[3]).toBeUndefined()
  })

  it('reports an in-bounds range for fuzzy folder matches', () => {
    const { result, folderMatches } = searchSongs(songs, 'vocaloyd')

    expect(result).toEqual([3])

    const match = folderMatches[3]
    expect(match).toBeDefined()
    expect(match.index).toBeGreaterThanOrEqual(0)
    expect(match.length).toBeGreaterThan(0)
    expect(match.index + match.length).toBeLessThanOrEqual('Vocaloid'.length)
  })

  it('tolerates entities without a folder', () => {
    const bare: SearchableSongs = {
      result: [1],
      entities: { 1: { title: 'melt' } },
    }

    expect(searchSongs(bare, 'melt').result).toEqual([1])
    expect(searchSongs(bare, 'vocaloid').result).toEqual([])
  })
})
