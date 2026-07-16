import fs from 'fs'
import fsPromises from 'node:fs/promises'
import path from 'path'
import { spawn } from 'child_process'
import getLogger from './Log.js'
import env from './cli.js'

const log = getLogger('Thumbnails')

const FFMPEG_TIMEOUT_MS = 60 * 1000
// filesystems store mtimes at varying granularity (FAT32=2s, exFAT=10ms, NAS
// varies), so compare source/thumbnail mtimes loosely or a coarse-grained
// volume would regenerate every thumbnail on every scan
const MTIME_TOLERANCE_MS = 2000
// tmp files older than this are leftovers from an interrupted generation
const TMP_MAX_AGE_MS = 60 * 60 * 1000

let ffmpegCheck: Promise<boolean> | null = null

class Thumbnails {
  static dir: string = env.KES_PATH_THUMBNAILS

  static getPath (mediaId: number): string {
    return path.join(this.dir, `${mediaId}.jpg`)
  }

  static exists (mediaId: number): boolean {
    return fs.existsSync(this.getPath(mediaId))
  }

  /**
   * Whether a thumbnail exists and still matches the source file's mtime
   * (generate() stamps the thumbnail with the source mtime; a replaced or
   * edited source file is detected by the mtimes no longer agreeing)
   */
  static isFresh (mediaId: number, sourceMtimeMs: number): boolean {
    try {
      const { mtimeMs } = fs.statSync(this.getPath(mediaId))
      return Math.abs(mtimeMs - sourceMtimeMs) < MTIME_TOLERANCE_MS
    } catch {
      return false
    }
  }

  /**
   * Map of mediaId => thumbnail mtimeMs for all existing thumbnails
   */
  static getIndex (): Map<number, number> {
    const index = new Map<number, number>()
    let files: string[]

    try {
      files = fs.readdirSync(this.dir)
    } catch {
      return index // no thumbnails folder yet
    }

    for (const file of files) {
      const match = file.match(/^(\d+)\.jpg$/)
      if (!match) continue

      try {
        index.set(parseInt(match[1], 10), fs.statSync(path.join(this.dir, file)).mtimeMs)
      } catch {
        // the scanner may be renaming/removing files concurrently
      }
    }

    return index
  }

  /**
   * Whether ffmpeg is available on this system (cached after first check)
   */
  static hasFfmpeg (): Promise<boolean> {
    if (!ffmpegCheck) {
      ffmpegCheck = new Promise((resolve) => {
        const proc = spawn('ffmpeg', ['-version'], { windowsHide: true, stdio: 'ignore' })
        proc.on('error', () => resolve(false))
        proc.on('close', code => resolve(code === 0))
      })
    }

    return ffmpegCheck
  }

  /**
   * Extract a video frame to {dir}/{mediaId}.jpg; resolves true on success.
   * Writes to a tmp file first so an interrupted run can't leave a partial
   * image at the final path, then stamps the source mtime and renames.
   */
  static async generate ({ mediaId, file, duration, mtimeMs }: { mediaId: number, file: string, duration: number, mtimeMs: number }): Promise<boolean> {
    const out = this.getPath(mediaId)
    const tmp = path.join(this.dir, `${mediaId}.tmp.jpg`)
    await fsPromises.mkdir(this.dir, { recursive: true })

    // seek partway in to skip intros/black frames
    const seek = Math.max(0, Math.min(duration * 0.25, duration - 1))

    return new Promise((resolve) => {
      const proc = spawn('ffmpeg', [
        '-y',
        '-loglevel', 'error',
        '-ss', seek.toFixed(2),
        '-i', file,
        '-frames:v', '1',
        '-vf', 'scale=480:-2',
        '-q:v', '4',
        tmp,
      ], { windowsHide: true })

      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        log.warn('ffmpeg timed out on %s; killing', file)
        proc.kill()
      }, FFMPEG_TIMEOUT_MS)

      let stderr = ''
      proc.stderr.on('data', (data) => {
        stderr += data
      })
      proc.on('error', (err) => {
        clearTimeout(timer)
        log.warn('ffmpeg error: %s', err.message)
        resolve(false)
      })
      proc.on('close', async (code) => {
        clearTimeout(timer)

        try {
          // ffmpeg can exit 0 with an empty file (e.g. seek past a truncated
          // stream), so require actual content
          if (!timedOut && code === 0 && (await fsPromises.stat(tmp)).size > 0) {
            // stamp with the source mtime for isFresh(); must be a Date --
            // utimes interprets bare numbers as *seconds* since epoch
            await fsPromises.utimes(tmp, new Date(mtimeMs), new Date(mtimeMs))
            await fsPromises.rename(tmp, out)
            resolve(true)
            return
          }

          log.warn('ffmpeg exited with code %s: %s', code, stderr.trim())
        } catch (err) {
          log.warn('could not finalize thumbnail for mediaId=%s: %s', mediaId, err.message)
        }

        // ffmpeg has exited, so removing the partial tmp file is safe now
        await fsPromises.unlink(tmp).catch(() => null)
        resolve(false)
      })
    })
  }

  /**
   * Remove thumbnails whose media no longer exists (plus any stale tmp files
   * from interrupted generations); returns number removed
   */
  static cleanup (validMediaIds: Set<number>): number {
    let files: string[]

    try {
      files = fs.readdirSync(this.dir)
    } catch {
      return 0 // no thumbnails folder yet
    }

    let count = 0

    for (const file of files) {
      const filePath = path.join(this.dir, file)
      const match = file.match(/^(\d+)\.jpg$/)

      if (match) {
        if (validMediaIds.has(parseInt(match[1], 10))) continue

        try {
          fs.unlinkSync(filePath)
          count++
        } catch (err) {
          log.warn('could not remove %s: %s', file, err.message)
        }
      } else if (/^\d+\.tmp\.jpg$/.test(file)) {
        // a scanner may be generating concurrently, so only remove tmp files
        // that are clearly abandoned
        try {
          if (Date.now() - fs.statSync(filePath).mtimeMs > TMP_MAX_AGE_MS) {
            fs.unlinkSync(filePath)
            count++
          }
        } catch {
          // file vanished or is locked; leave it for the next cleanup
        }
      }
    }

    return count
  }
}

export default Thumbnails
