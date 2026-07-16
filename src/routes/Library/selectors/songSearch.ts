import { Searcher } from 'fast-fuzzy'

// the subset of the songs slice the searcher needs; structural so tests can
// use plain fixtures without the store
export interface SearchableSongs {
  result: number[]
  entities: Record<number, { title: string, folder?: string }>
}

/** highlight range in the folder label, in original-string coordinates */
export interface FolderMatch {
  index: number
  length: number
}

export interface SongSearchResult {
  result: number[]
  folderMatches: Record<number, FolderMatch>
}

function buildSearcher (songs: SearchableSongs) {
  return new Searcher(songs.result as unknown as object[], {
    // match on the title plus the folder chip's label, so e.g. searching a
    // game or series name surfaces its songs; only screen-visible info is
    // indexed. search is case-insensitive by design (fast-fuzzy ignoreCase
    // defaults on; the query is pre-lowercased upstream)
    keySelector: ((songId: number) => {
      const song = songs.entities[songId]
      return song?.folder ? [song.title, song.folder] : song?.title ?? ''
    }) as unknown as (s: object) => string | string[],
    threshold: 0.8,
  })
}

// searchers are built lazily (only while a filter string exists) and memoized
// on the slice's identity, so library pushes and prefer-toggles outside of a
// search don't rebuild the trie on the UI thread
const searchers = new WeakMap<SearchableSongs, ReturnType<typeof buildSearcher>>()

export function searchSongs (songs: SearchableSongs, term: string): SongSearchResult {
  let searcher = searchers.get(songs)

  if (!searcher) {
    searcher = buildSearcher(songs)
    searchers.set(songs, searcher)
  }

  const matches = searcher.search(term, { returnMatchData: true })
  const folderMatches: Record<number, FolderMatch> = {}

  const result = matches.map((match) => {
    const songId = match.item as unknown as number

    // when the folder label is the best-matching key, keep the match range
    // (fast-fuzzy denormalizes it back to original-string coordinates) so the
    // chip can show why the song matched — fuzzy and differently-cased
    // matches included
    if (match.original === songs.entities[songId]?.folder) {
      folderMatches[songId] = { index: match.match.index, length: match.match.length }
    }

    return songId
  })

  return { result, folderMatches }
}
