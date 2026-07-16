import React, { useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import screenfull from 'screenfull'
import { ensureState } from 'redux-optimistic-ui'
import { useAppSelector } from 'store/hooks'
import { requestFullscreen } from 'lib/fullscreen'
import Button from 'components/Button/Button'
import Icon from 'components/Icon/Icon'
import VolumeSlider from 'components/Header/PlaybackCtrl/VolumeSlider/VolumeSlider'
import ColorCycle from 'routes/Player/components/PlayerTextOverlay/ColorCycle/ColorCycle'
import WatchUpNow from '../WatchUpNow/WatchUpNow'
import type { QueueItem } from 'shared/types'
import styles from './WatchPlayer.css'

// two-tier sync: estimate the player's *current* position (its 1Hz report
// is up to ~1s stale on arrival, so add the report's age), hard-seek only
// on big drift, and trim small drift by nudging playbackRate so the
// picture never visibly jumps
const SYNC_DEADBAND = 0.15 // s: close enough; play at 1x
const SYNC_SEEK = 1.5 // s: beyond this, hard-seek
const SEEK_LEAD = 0.25 // s: seek slightly ahead to cover the seek's own latency
const RATE_GAIN = 0.2 // playbackRate delta per second of drift
const RATE_MAX = 0.08 // ±8% cap; browsers pitch-correct so it stays unobtrusive
// after a hard seek, give a slow connection time to rebuffer before
// seeking again, instead of re-seeking on every 1Hz status update
const SEEK_COOLDOWN = 5000 // ms
const CONTROLS_TIMEOUT = 3000 // ms

const handleFullscreen = () => requestFullscreen('watch-fs-container')

interface WatchPlayerProps {
  width: number
  height: number
}

const WatchPlayer = ({ width, height }: WatchPlayerProps) => {
  const status = useAppSelector(state => state.status)
  const queueItem = useAppSelector((state) => {
    const item = ensureState(state.queue).entities[state.status.queueId]
    return item && !item.isOptimistic ? item as QueueItem : undefined
  })
  const song = useAppSelector(state => queueItem ? state.songs.entities[queueItem.songId] : undefined)
  const artist = useAppSelector(state => song ? state.artists.entities[song.artistId] : undefined)

  const [isStarted, setStarted] = useState(false)
  const [volume, setVolume] = useState(1)
  const [isControlsVisible, setControlsVisible] = useState(true)
  const [isBlocked, setBlocked] = useState(false) // autoplay blocked; needs a gesture
  const [localError, setLocalError] = useState('')

  const video = useRef<HTMLVideoElement>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastSeekAt = useRef(0)

  const mediaId = queueItem?.mediaType === 'mp4' ? queueItem.mediaId : null
  const isFollowable = isStarted
    && status.isPlayerPresent
    && !status.isErrored
    && !status.isAtQueueEnd
    && typeof mediaId === 'number'

  // a pending play() interrupted by pause()/load() rejects with AbortError
  // (not a real failure), and autoplay policy rejects with NotAllowedError
  // (needs a gesture, not an error overlay); only the rest are fatal
  const play = useCallback(() => {
    video.current?.play().then(() => setBlocked(false)).catch((err) => {
      if (err.name === 'AbortError') return
      if (err.name === 'NotAllowedError') return setBlocked(true)
      setLocalError(err.message)
    })
  }, [])

  // clear a stale error as soon as the queue item changes; onLoadStart alone
  // isn't enough since a non-mp4 (or unchanged-src) item never fires it
  // (see https://react.dev/learn/you-might-not-need-an-effect)
  const [prevQueueId, setPrevQueueId] = useState(status.queueId)
  if (prevQueueId !== status.queueId) {
    setPrevQueueId(status.queueId)
    if (localError) setLocalError('')
  }

  // (re)load the source when the queue item changes; keyed on queueId (like
  // the player's mediaKey) so back-to-back entries of the same media still
  // reload instead of keeping a possibly-errored element
  useEffect(() => {
    if (!video.current || !isStarted) return

    if (typeof mediaId !== 'number') {
      // non-mp4 or nothing queued: reset the element so a stale frame or
      // pending error doesn't linger behind the status overlay
      video.current.removeAttribute('src')
      video.current.load()
      return
    }

    video.current.src = `${document.baseURI}api/media/${mediaId}?type=video`
    video.current.load()
    video.current.playbackRate = 1
    lastSeekAt.current = 0 // a fresh song may hard-seek immediately (mid-join)
  }, [isStarted, status.queueId, mediaId])

  // age of the latest position report, for extrapolating the player's true
  // position between its 1Hz updates (set by the effect below before the
  // sync effect ever reads it)
  const statusAt = useRef(0)
  useEffect(() => {
    statusAt.current = performance.now()
  }, [status.isPlaying, status.position])

  // follow the player's status; position/queueId always arrive together in
  // one PLAYER_STATUS payload, so they're never mismatched mid-song-change
  useEffect(() => {
    if (!video.current || !isStarted) return

    if (!isFollowable) {
      video.current.pause()
      return
    }

    // estimate where the player is *right now*
    const expected = status.isPlaying
      ? status.position + (performance.now() - statusAt.current) / 1000
      : status.position
    const drift = video.current.currentTime - expected // >0: we're ahead

    if (!status.isPlaying) {
      // paused: a single silent re-align so both sides resume from the same
      // frame (no jitter concern while the picture is frozen)
      if (Math.abs(drift) > SYNC_DEADBAND) {
        video.current.playbackRate = 1
        video.current.currentTime = status.position
      }
    } else if (Math.abs(drift) > SYNC_SEEK && !video.current.seeking
      && performance.now() - lastSeekAt.current > SEEK_COOLDOWN) {
      // big drift (mid-join, replay, long stall): hard-seek, but not while
      // one is in flight or too recently, else a slow connection stalls ->
      // seeks -> stalls in a 1Hz storm
      lastSeekAt.current = performance.now()
      video.current.playbackRate = 1
      video.current.currentTime = expected + SEEK_LEAD
    } else if (Math.abs(drift) > SYNC_DEADBAND) {
      // small drift (song-start load time, brief stalls, seek residue):
      // converge by nudging the playback rate — no visible jumps, and the
      // ~1Hz status ticks keep this proportional loop updated
      const delta = Math.min(RATE_MAX, Math.max(-RATE_MAX, -drift * RATE_GAIN))
      video.current.playbackRate = 1 + delta
    } else {
      video.current.playbackRate = 1
    }

    // don't restart a video that legitimately finished slightly ahead of the
    // player, but do resume when a big seek (e.g. replay) was just applied;
    // while autoplay is blocked, wait for the RESUME gesture instead
    if (status.isPlaying && video.current.paused && !isBlocked
      && (!video.current.ended || Math.abs(drift) > SYNC_SEEK)) {
      play()
    } else if (!status.isPlaying && !video.current.paused) {
      video.current.pause()
    }
  }, [isBlocked, isFollowable, isStarted, play, status.isPlaying, status.position])

  // local volume only; never emitted to the room
  useEffect(() => {
    if (video.current) video.current.volume = volume
  }, [volume])

  const showControls = useCallback(() => {
    setControlsVisible(true)
    if (hideTimer.current) clearTimeout(hideTimer.current)
    hideTimer.current = setTimeout(() => setControlsVisible(false), CONTROLS_TIMEOUT)
  }, [])

  // clear the controls-hide timer on unmount
  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current)
  }, [])

  const handleStart = () => {
    setStarted(true)
    showControls()
  }

  // a click re-establishes user activation, so play() succeeds this time
  const handleResume = () => {
    showControls()
    play()
  }

  const handleVideoError = () => {
    const err = video.current?.error
    if (err) setLocalError(`${err.message} (code ${err.code})`)
  }

  let overlay = null

  if (!isStarted) {
    overlay = (
      <button className={styles.startButton} onClick={handleStart} aria-label='Start watching'>
        <Icon icon='PLAY' />
        <div className={styles.startLabel}>WATCH</div>
      </button>
    )
  } else if (!status.isPlayerPresent) {
    overlay = <ColorCycle text='PLAYER IS OFFLINE' className={styles.message} />
  } else if (status.isErrored) {
    overlay = <ColorCycle text='PLAYER HIT A SNAG' className={styles.message} />
  } else if (localError) {
    overlay = <ColorCycle text='OOPS... VIDEO ERROR' className={styles.message} />
  } else if (isBlocked) {
    overlay = (
      <button className={styles.startButton} onClick={handleResume} aria-label='Resume watching'>
        <Icon icon='PLAY' />
        <div className={styles.startLabel}>RESUME</div>
      </button>
    )
  } else if (!queueItem || status.isAtQueueEnd) {
    overlay = <ColorCycle text='WAITING FOR SONGS' className={styles.message} />
  } else if (queueItem.mediaType !== 'mp4') {
    overlay = <ColorCycle text='FORMAT NOT SUPPORTED' className={styles.message} />
  }

  return (
    <div
      className={clsx(styles.container, isStarted && !isControlsVisible && styles.idle)}
      style={{ width, height }}
      onMouseMove={showControls}
      onTouchStart={showControls}
      onFocus={showControls}
    >
      <video
        className={styles.video}
        playsInline
        preload='auto'
        onError={handleVideoError}
        onLoadStart={() => setLocalError('')}
        ref={video}
      />

      {overlay && (
        <div className={styles.overlay}>
          {overlay}
        </div>
      )}

      {isFollowable && !overlay && queueItem && (
        <WatchUpNow
          queueId={queueItem.queueId}
          title={song?.title ?? ''}
          artist={artist?.name ?? ''}
          singer={queueItem.userDisplayName}
        />
      )}

      {isStarted && (
        <div className={clsx(styles.controls, !isControlsVisible && styles.controlsHidden)}>
          <div className={styles.volume}>
            <VolumeSlider
              volume={volume}
              onVolumeChange={setVolume}
            />
          </div>
          {screenfull.isEnabled && (
            <Button
              className={styles.btn}
              icon='FULLSCREEN'
              onClick={handleFullscreen}
              size={42}
              aria-label='Enter Fullscreen'
            />
          )}
        </div>
      )}
    </div>
  )
}

export default WatchPlayer
