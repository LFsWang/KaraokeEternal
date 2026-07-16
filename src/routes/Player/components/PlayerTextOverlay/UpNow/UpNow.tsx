import React from 'react'
import AutoHideTransition from 'components/AutoHideTransition/AutoHideTransition'
import UserImage from 'components/UserImage/UserImage'
import type { QueueItem } from 'shared/types'
import styles from './UpNow.css'

interface UpNowProps {
  queueItem: QueueItem
}

const UpNow = ({ queueItem }: UpNowProps) => (
  <AutoHideTransition
    triggerKey={queueItem.queueId}
    className={styles.container}
    classNames={{
      enterActive: styles.enterActive,
      enterDone: styles.enterDone,
      exitActive: styles.exitActive,
    }}
  >
    <div className={styles.innerContainer}>
      <UserImage
        userId={queueItem.userId}
        dateUpdated={queueItem.userDateUpdated}
        className={styles.userImage}
      />
      <div className={styles.user}>
        {queueItem.userDisplayName}
      </div>
    </div>
  </AutoHideTransition>
)

export default UpNow
