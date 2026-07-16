import React from 'react'
import AutoHideTransition from 'components/AutoHideTransition/AutoHideTransition'
import styles from './WatchUpNow.css'

interface WatchUpNowProps {
  queueId: number
  title: string
  artist: string
  singer: string
}

// briefly shows the current song's info when a new song starts,
// then fades out to keep the capture clean (mirrors the player's UpNow)
const WatchUpNow = ({ queueId, title, artist, singer }: WatchUpNowProps) => (
  <AutoHideTransition
    triggerKey={queueId}
    className={styles.container}
    classNames={{
      enterActive: styles.enterActive,
      enterDone: styles.enterDone,
      exitActive: styles.exitActive,
    }}
  >
    <div className={styles.innerContainer}>
      <div className={styles.title}>{title}</div>
      <div className={styles.artist}>{artist}</div>
      <div className={styles.singer}>{singer}</div>
    </div>
  </AutoHideTransition>
)

export default WatchUpNow
