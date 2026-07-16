import React, { useState, useEffect, useRef } from 'react'
import { CSSTransition } from 'react-transition-group'

interface AutoHideTransitionProps {
  // (re)starts the show/hide cycle whenever it changes
  triggerKey: React.Key
  timeout?: number
  className?: string
  classNames: {
    enterActive?: string
    enterDone?: string
    exitActive?: string
  }
  children: React.ReactNode
}

// transitions its children in when triggerKey changes, then back out after
// a timeout; the show/hide shell shared by the player's UpNow banner and
// the watch view's WatchUpNow
const AutoHideTransition = ({
  triggerKey,
  timeout = 5000,
  className,
  classNames,
  children,
}: AutoHideTransitionProps) => {
  const [show, setShow] = useState(false)
  const timeoutID = useRef<ReturnType<typeof setTimeout> | null>(null)
  const rafID = useRef<number | null>(null)
  const nodeRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    // wait a frame so CSSTransition sees the flip and (re)runs the enter
    rafID.current = requestAnimationFrame(() => {
      setShow(true)
    })

    timeoutID.current = setTimeout(() => {
      setShow(false)
    }, timeout)

    return () => {
      if (rafID.current) cancelAnimationFrame(rafID.current)
      if (timeoutID.current) clearTimeout(timeoutID.current)
    }
  }, [timeout, triggerKey])

  return (
    <CSSTransition
      nodeRef={nodeRef}
      in={show}
      timeout={500}
      classNames={classNames}
    >
      <div ref={nodeRef} className={className} translate='no'>
        {children}
      </div>
    </CSSTransition>
  )
}

export default AutoHideTransition
