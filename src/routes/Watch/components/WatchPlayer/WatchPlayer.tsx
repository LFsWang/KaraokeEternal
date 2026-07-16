import React, { useCallback, useEffect, useRef, useState } from 'react'
import clsx from 'clsx'
import screenfull from 'screenfull'
import { ensureState } from 'redux-optimistic-ui'
import { useAppSelector } from 'store/hooks'
import Button from 'components/Button/Button'
import Icon from 'components/Icon/Icon'
import VolumeSlider from 'components/Header/PlaybackCtrl/VolumeSlider/VolumeSlider'
import ColorCycle from 'routes/Player/components/PlayerTextOverlay/ColorCycle/ColorCycle'
import WatchUpNow from '../WatchUpNow/WatchUpNow'
import type { QueueItem } from 'shared/types'
import styles from './WatchPlayer.css'

// how far local playback may drift from the player's reported position
// (at most ~1s stale at 1Hz status) before hard-seeking to catch up
const SYNC_TOLERANCE = 2 // seconds
const CONTROLS_TIMEOUT = 3000 // ms

const handleFullscreen = () => {
  if (screenfull.isEnabled) {
    const el = document.getElementById('watch-fs-container')
    screenfull.request(el)
  }
}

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
  const [localError, setLocalError] = useState('')

  const video = useRef<HTMLVideoElement>(null)
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const mediaId = queueItem?.mediaType === 'mp4' ? queueItem.mediaId : null
  const isFollowable = isStarted
    && status.isPlayerPresent
    && !status.isErrored
    && !status.isAtQueueEnd
    && typeof mediaId === 'number'

  // (re)load the source when the current song changes
  // (a stale error is cleared by onLoadStart once the new load kicks off)
  useEffect(() => {
    if (!video.current || !isStarted || typeof mediaId !== 'number') return

    video.current.src = `${document.baseURI}api/media/${mediaId}?type=video`
    video.current.load()
  }, [isStarted, mediaId])

  // follow the player's status; position/queueId always arrive together in
  // one PLAYER_STATUS payload, so they're never mismatched mid-song-change
  useEffect(() => {
    if (!video.current || !isStarted) return

    if (!isFollowable) {
      video.current.pause()
      return
    }

    const drift = Math.abs(video.current.currentTime - status.position)

    if (drift > SYNC_TOLERANCE) {
      video.current.currentTime = status.position
    }

    // don't restart a video that legitimately finished slightly ahead of the
    // player, but do resume when a big seek (e.g. replay) was just applied
    if (status.isPlaying && video.current.paused && (!video.current.ended || drift > SYNC_TOLERANCE)) {
      video.current.play().catch(err => setLocalError(err.message))
    } else if (!status.isPlaying && !video.current.paused) {
      video.current.pause()
    }
  }, [isFollowable, isStarted, status.isPlaying, status.position])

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
