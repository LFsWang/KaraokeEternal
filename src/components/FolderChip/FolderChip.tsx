import React from 'react'
import clsx from 'clsx'
import styles from './FolderChip.css'

interface FolderChipProps {
  className?: string
  folder: string
  /**
   * highlight range in folder (original-string coordinates, from fast-fuzzy
   * match data); passed in search results when the folder is why the song
   * matched — covers fuzzy and differently-cased matches too
   */
  match?: { index: number, length: number }
}

// small label showing which folder a song's media comes from; meant to sit
// inside a flex row next to text that may ellipsize
const FolderChip = ({ className, folder, match }: FolderChipProps) => (
  <span className={clsx(styles.container, className)}>
    {match && match.length > 0
      ? (
          <>
            {folder.slice(0, match.index)}
            <mark>{folder.slice(match.index, match.index + match.length)}</mark>
            {folder.slice(match.index + match.length)}
          </>
        )
      : folder}
  </span>
)

export default FolderChip
