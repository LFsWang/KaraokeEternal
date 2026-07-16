import React, { useState, useEffect, useRef } from 'react'
import { CSSTransition } from 'react-transition-group'
import styles from './WatchUpNow.css'

interface WatchUpNowProps {
  queueId: number
  title: string
  artist: string
  singer: string
}

// briefly shows the current song's info when a new song starts,
// then fades out to keep the capture clean (mirrors the player's UpNow)
const WatchUpNow = ({ queueId, title, artist, singer }: WatchUpNowProps) => {
  const [show, setShow] = useState(false)
  const timeoutID = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nodeRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (timeoutID.current) {
      clearTimeout(timeoutID.current)
    }

    requestAnimationFrame(() => {
      setShow(true)
    })

    timeoutID.current = setTimeout(() => {
      setShow(false)
    }, 5000)

    return () => {
      if (timeoutID.current) {
        clearTimeout(timeoutID.current)
      }
    }
  }, [queueId])

  return (
    <CSSTransition
      nodeRef={nodeRef}
      in={show}
      timeout={500}
      classNames={{
        enterActive: styles.enterActive,
        enterDone: styles.enterDone,
        exitActive: styles.exitActive,
      }}
    >
      <div ref={nodeRef} className={styles.container} translate='no'>
        <div className={styles.innerContainer}>
          <div className={styles.title}>{title}</div>
          <div className={styles.artist}>{artist}</div>
          <div className={styles.singer}>{singer}</div>
        </div>
      </div>
    </CSSTransition>
  )
}

export default WatchUpNow
