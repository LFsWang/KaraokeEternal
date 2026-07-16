import { ensureState } from 'redux-optimistic-ui'
import { createSelector } from '@reduxjs/toolkit'
import { Searcher } from 'fast-fuzzy'
import { RootState } from 'store/store'
import { searchSongs, SongSearchResult } from './songSearch'

const getArtists = (state: RootState) => state.artists
const getSongs = (state: RootState) => state.songs
const getFilterStr = (state: RootState) => state.library.filterStr.trim().toLowerCase()
const getFilterStarred = (state: RootState) => state.library.filterStarred
const getStarredArtists = (state: RootState) => ensureState(state.userStars).starredArtists
const getStarredSongs = (state: RootState) => ensureState(state.userStars).starredSongs

// artist searcher, built lazily (only while a filter string exists) and
// memoized on the slice's identity — same pattern as songSearch.ts
const artistSearchers = new WeakMap<RootState['artists'], Searcher<object, { threshold: number }>>()

function getArtistSearcher (artists: RootState['artists']) {
  let searcher = artistSearchers.get(artists)

  if (!searcher) {
    searcher = new Searcher(artists.result as unknown as object[], {
      keySelector: ((artistId: number) => artists.entities[artistId].name) as unknown as (s: object) => string,
      threshold: 0.8,
    })
    artistSearchers.set(artists, searcher)
  }

  return searcher
}

// #1: keyword filters
const getArtistsByKeyword = createSelector(
  [getArtists, getFilterStr],
  (artists, str) => {
    if (!str) return artists.result

    return getArtistSearcher(artists).search(str, {
      returnMatchData: true,
    }).map(match => match.item as unknown as number)
  })

const EMPTY_SEARCH: Pick<SongSearchResult, 'folderMatches'> = { folderMatches: {} }

const getSongsByKeyword = createSelector(
  [getSongs, getFilterStr],
  (songs, str): SongSearchResult => {
    if (!str) return { ...EMPTY_SEARCH, result: songs.result }

    return searchSongs(songs, str)
  })

// #2: starred/hidden filters
const getArtistsByView = createSelector(
  [getArtistsByKeyword, getFilterStarred, getStarredArtists],
  (artistsWithKeyword, filterStarred, starredArtists) =>
    artistsWithKeyword.filter((artistId) => {
      return filterStarred ? starredArtists.includes(artistId) : true
    }),
)

const getSongsByView = createSelector(
  [getSongsByKeyword, getFilterStarred, getStarredSongs],
  (songsWithKeyword, filterStarred, starredSongs) =>
    songsWithKeyword.result.filter((songId) => {
      return filterStarred ? starredSongs.includes(songId) : true
    }),
)

const getSearchResults = createSelector(
  [getArtistsByView, getSongsByView, getSongsByKeyword],
  (artistsResult, songsResult, { folderMatches }) => ({
    artistsResult,
    songsResult,
    // why each song matched, when the reason is its folder label; the chip
    // highlights the range
    songFolderMatches: folderMatches,
  }),
)

export default getSearchResults
