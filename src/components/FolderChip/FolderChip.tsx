import React from 'react'
import clsx from 'clsx'
import styles from './FolderChip.css'

interface FolderChipProps {
  className?: string
  folder: string
}

// small label showing which folder a song's media comes from; meant to sit
// inside a flex row next to text that may ellipsize
const FolderChip = ({ className, folder }: FolderChipProps) => (
  <span className={clsx(styles.container, className)}>{folder}</span>
)

export default FolderChip
