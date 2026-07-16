import React from 'react'
import clsx from 'clsx'
import Highlighter from 'react-highlight-words'
import styles from './FolderChip.css'

interface FolderChipProps {
  className?: string
  filterKeywords?: string[]
  folder: string
}

// small label showing which folder a song's media comes from; meant to sit
// inside a flex row next to text that may ellipsize. pass filterKeywords in
// search results so a folder match shows why the song matched
const FolderChip = ({ className, filterKeywords, folder }: FolderChipProps) => (
  <span className={clsx(styles.container, className)}>
    {filterKeywords?.length
      ? <Highlighter autoEscape textToHighlight={folder} searchWords={filterKeywords} />
      : folder}
  </span>
)

export default FolderChip
