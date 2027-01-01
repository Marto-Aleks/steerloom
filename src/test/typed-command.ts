/** Finds a whole command by its text: each of its words is an element. */
export const typedCommand =
  (command: string) => (_: string, element: Element | null) =>
    element?.tagName === 'CODE' && element.textContent === command
