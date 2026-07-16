import { describe, it, expect } from 'vitest'
import { getRelPathFolders } from './relPath.js'

describe('getRelPathFolders', () => {
  it('returns folder levels outermost first, excluding the filename', () => {
    expect(getRelPathFolders('Games/SomeGame/song.mp4')).toEqual(['Games', 'SomeGame'])
  })

  it('splits on backslashes (rows scanned before relPath normalization)', () => {
    expect(getRelPathFolders('Games\\SomeGame\\song.mp4')).toEqual(['Games', 'SomeGame'])
    expect(getRelPathFolders('Games\\SomeGame/song.mp4')).toEqual(['Games', 'SomeGame'])
  })

  it('returns an empty array for root-level files', () => {
    expect(getRelPathFolders('song.mp4')).toEqual([])
    expect(getRelPathFolders('')).toEqual([])
  })

  it('drops empty segments from consecutive or leading separators', () => {
    expect(getRelPathFolders('/Games//SomeGame/song.mp4')).toEqual(['Games', 'SomeGame'])
  })
})
