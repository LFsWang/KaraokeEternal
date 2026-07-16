import fsPromises, { type FileHandle } from 'node:fs/promises'
import KoaRouter from '@koa/router'
import Media from '../Media/Media.js'
import Thumbnails from '../lib/Thumbnails.js'
const router = new KoaRouter({ prefix: '/api' })

// lists underlying media for a given song
router.get('/song/:songId', async (ctx) => {
  // must be admin
  if (!ctx.user.isAdmin) {
    ctx.throw(401)
  }

  const songId = parseInt(ctx.params.songId, 10)

  if (Number.isNaN(songId)) {
    ctx.throw(401, 'Invalid songId')
  }

  const res = Media.search({ songId })

  if (!res.result.length) {
    ctx.throw(404)
  }

  ctx.body = res
})

// get a song's thumbnail image (any signed-in user)
router.get('/song/:songId/thumbnail', async (ctx) => {
  if (ctx.user.userId === null) {
    ctx.throw(401)
  }

  const songId = parseInt(ctx.params.songId, 10)

  if (Number.isNaN(songId)) {
    ctx.throw(422, 'invalid songId')
  }

  const res = Media.search({ songId })

  // prefer the preferred media's thumbnail, else first available (path priority order)
  let file: string | undefined

  for (const mediaId of res.result) {
    if (!Thumbnails.exists(mediaId)) continue

    if (res.entities[mediaId].isPreferred) {
      file = Thumbnails.getPath(mediaId)
      break
    }

    file = file ?? Thumbnails.getPath(mediaId)
  }

  if (!file) {
    ctx.throw(404)
  }

  // the file can vanish between the exists() check and streaming (cleanup or
  // a concurrent regeneration), so open first and 404 on failure
  let fh: FileHandle

  try {
    fh = await fsPromises.open(file, 'r')
  } catch {
    return ctx.throw(404)
  }

  const stats = await fh.stat()

  // the URL carries a version (?v=), so cache aggressively
  ctx.set('Cache-Control', 'private, max-age=86400, immutable')
  ctx.length = stats.size
  ctx.type = 'image/jpeg'
  ctx.body = fh.createReadStream() // closes the handle when the stream ends
})

export default router
