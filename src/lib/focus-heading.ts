/**
 * After the view changed, keyboard and screen reader continue at its heading
 * instead of at a button that is gone.
 */
export function focusHeading(
  /** The heading of the part that changed, where the page is a long one. */
  part?: string,
) {
  window.requestAnimationFrame(() => {
    const heading =
      (part && document.getElementById(part)) ||
      document.querySelector<HTMLElement>('#main-content h1')
    if (!heading) return
    heading.tabIndex = -1
    heading.focus({ preventScroll: true })
  })
}
