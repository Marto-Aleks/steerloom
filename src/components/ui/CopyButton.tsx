import type { ButtonHTMLAttributes } from 'react'
import { Check, Copy } from 'lucide-react'
import { UiIcon } from '../UiIcon'
import { GlassButton } from './GlassButton'

interface CopyFaceProps {
  /** What it copies, as in "Copy briefing". */
  label: string
  /** True for the moment after it copied (hooks/useCopied.ts). */
  copied: boolean
}

interface CopyButtonProps
  extends
    CopyFaceProps,
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** quiet: a plain icon and a link-like label, where several stand together. */
  variant?: 'secondary' | 'quiet'
}

/**
 * A button that copies. Its tile carries the copy icon, which turns into a
 * tick while the button says "Copied". The two icons share the tile and the
 * two labels share a cell, so the button keeps its size.
 */
export function CopyButton({
  label,
  copied,
  className = '',
  variant = 'secondary',
  ...props
}: CopyButtonProps) {
  return (
    <GlassButton
      className={`copy-button ${className}`.trim()}
      variant={variant}
      data-copied={copied || undefined}
      {...props}
    >
      <CopyFace label={label} copied={copied} />
    </GlassButton>
  )
}

/** The button in a picture: it looks the same and cannot be pressed. */
export function CopyPicture({ label }: Pick<CopyFaceProps, 'label'>) {
  return (
    <span
      className="glass-button copy-button"
      data-variant="secondary"
      data-picture="true"
    >
      <CopyFace label={label} copied={false} />
    </span>
  )
}

function CopyFace({ label, copied }: CopyFaceProps) {
  return (
    <>
      <span className="copy-button__tile" aria-hidden="true">
        <UiIcon icon={Copy} size={16} strokeWidth={2.25} />
        <UiIcon icon={Check} size={16} strokeWidth={2.25} />
      </span>
      <span className="copy-button__label">
        <span aria-hidden={copied || undefined}>{label}</span>
        <span aria-hidden={!copied || undefined}>Copied</span>
      </span>
    </>
  )
}
