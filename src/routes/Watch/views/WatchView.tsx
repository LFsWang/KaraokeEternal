import React, { useEffect } from 'react'
import screenfull from 'screenfull'
import { useAppSelector } from 'store/hooks'
import WatchPlayer from '../components/WatchPlayer/WatchPlayer'
import styles from './WatchView.css'

const WatchView = () => {
  const { innerWidth, innerHeight, headerHeight, footerHeight } = useAppSelector(state => state.ui)
  const viewportHeight = innerHeight - headerHeight - footerHeight

  // set page title
  useEffect(() => {
    document.title = 'Karaoke Eternal | Watch'
  }, [])

  return (
    <div style={{ overflow: 'hidden' }}>
      <div
        id='watch-fs-container'
        className={styles.container}
        style={{
          top: screenfull.isFullscreen ? 0 : headerHeight,
          width: innerWidth,
          height: screenfull.isFullscreen ? innerHeight : viewportHeight,
          overflow: 'hidden',
        }}
      >
        <WatchPlayer
          width={innerWidth}
          height={screenfull.isFullscreen ? innerHeight : viewportHeight}
        />
      </div>
    </div>
  )
}

export default WatchView
