import React, { useState } from 'react'
import clsx from 'clsx'
import styles from './SongThumbnail.css'

interface SongThumbnailProps {
  className?: string
  onClick?: () => void
  songId: number
  version: string | null
}

const SongThumbnailContent = ({ songId, version }: { songId: number, version: string }) => {
  const [isLoading, setIsLoading] = useState(true)
  const [isErrored, setIsErrored] = useState(false)

  const handleLoaded = () => setIsLoading(false)

  const handleError = () => {
    setIsLoading(false)
    setIsErrored(true)
  }

  return (
    <>
      {!isErrored && (
        <img
          alt=''
          className={styles.image}
          draggable={false}
          loading='lazy'
          onLoad={handleLoaded}
          onError={handleError}
          src={`${document.baseURI}api/song/${songId}/thumbnail?v=${version}`}
        />
      )}

      {/* rendered after (on top of) the image; display:none on a lazy image
          would prevent it from ever loading */}
      {(isLoading || isErrored) && (
        <div className={styles.fallback} aria-hidden>♪</div>
      )}
    </>
  )
}

const SongThumbnail = ({ className, onClick, songId, version }: SongThumbnailProps) => (
  <div className={clsx(styles.container, className)} onClick={onClick}>
    {version === null
      ? <div className={styles.fallback} aria-hidden>♪</div>
      // key remounts the content when the version changes, so a previously
      // failed load retries once a (re)generated thumbnail is pushed
      : <SongThumbnailContent key={`${songId}-${version}`} songId={songId} version={version} />}
  </div>
)

export default SongThumbnail
