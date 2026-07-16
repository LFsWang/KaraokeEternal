import screenfull from 'screenfull'

// request fullscreen on the element with the given id
// (no-op if the browser doesn't support it or the element isn't mounted)
export const requestFullscreen = (elementId: string) => {
  if (screenfull.isEnabled) {
    const el = document.getElementById(elementId)
    if (el) screenfull.request(el)
  }
}
