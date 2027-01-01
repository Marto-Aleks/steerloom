import { Fragment } from 'react'

/**
 * A command to read and to type, for inside a `<code>`. Where it does not fit
 * on one line it wraps between its words, or after a slash: broken inside
 * `--prefix`, it would read as another command.
 */
export function CommandWords({ command }: { command: string }) {
  return command.split(' ').map((word, index) => (
    <Fragment key={index}>
      {index > 0 && ' '}
      <span className="command-word">
        {word.split('/').map((part, at) => (
          <Fragment key={at}>
            {at > 0 && (
              <>
                /<wbr />
              </>
            )}
            {part}
          </Fragment>
        ))}
      </span>
    </Fragment>
  ))
}
