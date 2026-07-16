import sql from 'sqlate'
import { db } from '../lib/Database.js'
import getLogger from '../lib/Log.js'
import { performance } from 'perf_hooks'
import { Song, Artist } from '../../shared/types.js'
import Media from '../Media/Media.js'
import Thumbnails from '../lib/Thumbnails.js'

const log = getLogger('Library')

// derive folder labels from a media file's location: every folder level of
// relPath (outermost first; clients show the innermost and search all of
// them), else the media path's own folder name
// (split on both separators; rows scanned before relPath normalization may
// still contain backslashes)
function getFolders (mediaPath: string, relPath: string): string[] {
  const parts = relPath.split(/[\\/]/).slice(0, -1).filter(Boolean)
  if (parts.length) return parts

  const base = mediaPath.split(/[\\/]/).filter(Boolean).pop()
  return base ? [base] : []
}

// one media row of a song, as selected by get()/Media.search
interface SongMediaRow {
  mediaId: number
  duration: number
  relPath: string
  isPreferred: number
  artistId: number
  songId: number
  title: string
  path: string
}

// build a client-facing song entity from all of a song's media rows, which
// MUST be ordered isPreferred DESC, priority ASC, mediaId ASC: the first row
// is the song's representative media, and the thumbnail comes from the first
// media that has one (matching the thumbnail endpoint's selection)
function buildSongEntity (rows: SongMediaRow[], thumbs: Map<number, number>): Song {
  const rep = rows[0]
  let thumbnail: string | null = null

  for (const row of rows) {
    const mtimeMs = thumbs.get(row.mediaId)

    if (mtimeMs !== undefined) {
      thumbnail = `${row.mediaId}-${Math.round(mtimeMs)}`
      break
    }
  }

  return {
    artistId: rep.artistId,
    duration: rep.duration,
    folders: getFolders(rep.path, rep.relPath),
    songId: rep.songId,
    title: rep.title,
    numMedia: rows.length,
    thumbnail,
  }
}

class Library {
  static cache: {
    version: number | null
    artists?: { result: number[], entities: Record<number, Artist> }
    songs?: { result: number[], entities: Record<number, Song> }
  } = { version: null }

  static starCountsCache: {
    version: number | null
    artists?: Record<number, number>
    songs?: Record<number, number>
  } = { version: null }

  /**
  * Get artists and songs in a format suitable for sending to clients.
  * Should not include songs or artists for which there are no media.
  */
  static get (): typeof Library.cache {
    // already cached?
    if (this.cache.version) return this.cache

    const startTime = performance.now()

    const SongIdsByArtist: Record<number, number[]> = {}
    const artists = {
      result: [],
      entities: {},
    }
    const songs: { result: number[], entities: Record<number, Song> } = {
      result: [],
      entities: {},
    }

    // query #1: songs (one row per media; grouped per song in JS below so the
    // representative media is deterministic, instead of relying on SQLite's
    // bare-column-in-GROUP-BY behavior)
    {
      const query = sql`
        SELECT media.mediaId AS mediaId, media.duration AS duration, media.relPath AS relPath,
          media.isPreferred AS isPreferred, songs.artistId AS artistId, songs.songId AS songId,
          songs.title AS title, paths.path AS path
        FROM media
          INNER JOIN songs USING (songId)
          INNER JOIN paths USING (pathId)
        ORDER BY songs.titleNorm, songs.songId, media.isPreferred DESC, paths.priority ASC, media.mediaId ASC
      `
      const rows = db.all<SongMediaRow>(String(query), query.parameters)
      const thumbs = Thumbnails.getIndex()

      let group: SongMediaRow[] = []

      const flush = () => {
        if (!group.length) return

        const song = buildSongEntity(group, thumbs)
        songs.entities[song.songId] = song
        songs.result.push(song.songId)

        // add to artist's songIds
        if (typeof SongIdsByArtist[song.artistId] === 'undefined') {
          SongIdsByArtist[song.artistId] = []
        }

        SongIdsByArtist[song.artistId].push(song.songId)
        group = []
      }

      for (const row of rows) {
        if (group.length && group[0].songId !== row.songId) flush()
        group.push(row)
      }

      flush()
    }

    // query #2: artists
    {
      const query = sql`
        SELECT artistId, name
        FROM artists
        ORDER BY nameNorm ASC
      `
      const rows = db.all<Artist>(String(query), query.parameters)

      for (const row of rows) {
        if (SongIdsByArtist[row.artistId]) {
          artists.result.push(row.artistId)
          artists.entities[row.artistId] = row
          artists.entities[row.artistId].songIds = SongIdsByArtist[row.artistId]
        }
      }
    }

    log.info('built library cache in %sms', (performance.now() - startTime).toFixed(3))

    // cache result
    this.cache = {
      artists,
      songs,
      version: Date.now(),
    }

    return this.cache
  }

  /**
  * Get single song in format similar to get()
  */
  static getSong (songId: number): Record<number, Song> {
    const { result, entities } = Media.search({ songId })
    if (!result.length) return {}

    // Media.search returns rows in (priority, mediaId) order; stable-sort
    // preferred first so the representative matches get()'s selection
    const rows: SongMediaRow[] = result.map(mediaId => entities[mediaId])
    rows.sort((a, b) => b.isPreferred - a.isPreferred)

    return {
      [songId]: buildSongEntity(rows, Thumbnails.getIndex()),
    }
  }

  /**
  * Matches or creates artist and song
  */
  static matchSong (parsed: { artist: string, artistNorm: string, title: string, titleNorm: string }): {
    artistId?: number
    artist?: string
    artistNorm?: string
    songId?: number
    title?: string
    titleNorm?: string
  } {
    const match: { artistId?: number, artist?: string, artistNorm?: string, songId?: number, title?: string, titleNorm?: string } = {}

    // match artist
    {
      const query = sql`
        SELECT *
        FROM artists
        WHERE nameNorm = ${parsed.artistNorm}
      `
      const row = db.get<{ artistId: number, name: string, nameNorm: string }>(String(query), query.parameters)

      if (row) {
        log.debug('matched artist: %s', row.name)
        match.artistId = row.artistId
        match.artist = row.name
        match.artistNorm = row.nameNorm
      } else {
        log.debug('new artist: %s', parsed.artist)

        const fields = new Map()
        fields.set('name', parsed.artist)
        fields.set('nameNorm', parsed.artistNorm)

        const query = sql`
          INSERT INTO artists ${sql.tuple(Array.from(fields.keys()).map(sql.column))}
          VALUES ${sql.tuple(Array.from(fields.values()))}
        `
        const res = db.run(String(query), query.parameters)

        if (!Number.isInteger(res.lastID)) {
          throw new Error('invalid artistId after insert')
        }

        match.artistId = res.lastID
        match.artist = parsed.artist
        match.artistNorm = parsed.artistNorm
      }
    }

    // match song title
    {
      const query = sql`
        SELECT *
        FROM songs
        WHERE artistId = ${match.artistId} AND titleNorm = ${parsed.titleNorm}
      `
      const row = db.get<{ songId: number, title: string, titleNorm: string }>(String(query), query.parameters)

      if (row) {
        log.debug('matched song: %s', row.title)
        match.songId = row.songId
        match.title = row.title
        match.titleNorm = row.titleNorm
      } else {
        log.debug('new song: %s', parsed.title)

        const fields = new Map()
        fields.set('artistId', match.artistId)
        fields.set('title', parsed.title)
        fields.set('titleNorm', parsed.titleNorm)

        const query = sql`
          INSERT INTO songs ${sql.tuple(Array.from(fields.keys()).map(sql.column))}
          VALUES ${sql.tuple(Array.from(fields.values()))}
        `
        const res = db.run(String(query), query.parameters)

        if (!Number.isInteger(res.lastID)) {
          throw new Error('invalid songId after insert')
        }

        match.songId = res.lastID
        match.title = parsed.title
        match.titleNorm = parsed.titleNorm
      }
    }

    return match
  }

  /**
  * Gets a user's starred artists and songs
  */
  static getUserStars (userId: number): { starredArtists: number[], starredSongs: number[] } {
    let starredArtists, starredSongs

    // get starred artists
    {
      const query = sql`
        SELECT artistId
        FROM artistStars
        WHERE userId = ${userId}
      `
      const rows = db.all<{ artistId: number }>(String(query), query.parameters)

      starredArtists = rows.map(row => row.artistId)
    }

    // get starred songs
    {
      const query = sql`
        SELECT songId
        FROM songStars
        WHERE userId = ${userId}
      `
      const rows = db.all<{ songId: number }>(String(query), query.parameters)

      starredSongs = rows.map(row => row.songId)
    }

    return { starredArtists, starredSongs }
  }

  /**
  * Add a user's star to a song
  */
  static starSong (songId: number, userId: number): number {
    const fields = new Map()
    fields.set('songId', songId)
    fields.set('userId', userId)

    const query = sql`
      INSERT OR IGNORE INTO songStars ${sql.tuple(Array.from(fields.keys()).map(sql.column))}
      VALUES ${sql.tuple(Array.from(fields.values()))}
    `
    const res = db.run(String(query), query.parameters)

    if (res.changes) {
      // invalidate cache
      this.starCountsCache.version = null
    }

    return res.changes
  }

  /**
  * Remove a user's star from a song
  */
  static unstarSong (songId: number, userId: number): number {
    const query = sql`
      DELETE FROM songStars
      WHERE userId = ${userId} AND songId = ${songId}
    `
    const res = db.run(String(query), query.parameters)

    if (res.changes) {
      // invalidate cache
      this.starCountsCache.version = null
    }

    return res.changes
  }

  /**
  * Gets artist and song star counts
  */
  static getStarCounts (): typeof Library.starCountsCache {
    // already cached?
    if (this.starCountsCache.version) return this.starCountsCache

    const startTime = performance.now()

    const artists = {}
    const songs = {}

    // get artist star counts
    {
      const query = sql`
        SELECT artistId, COUNT(userId) AS count
        FROM artistStars
        GROUP BY artistId
      `
      const rows = db.all<{ artistId: number, count: number }>(String(query), query.parameters)

      rows.forEach((row) => {
        artists[row.artistId] = row.count
      })
    }

    // get song star counts
    {
      const query = sql`
        SELECT songId, COUNT(userId) AS count
        FROM songStars
        GROUP BY songId
      `
      const rows = db.all<{ songId: number, count: number }>(String(query), query.parameters)

      rows.forEach((row) => {
        songs[row.songId] = row.count
      })
    }

    log.info('built star count cache in %sms', (performance.now() - startTime).toFixed(3))

    this.starCountsCache = {
      artists,
      songs,
      version: Date.now(),
    }

    return this.starCountsCache
  }
}

export default Library
