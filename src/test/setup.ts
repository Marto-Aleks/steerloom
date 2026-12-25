import { configure } from '@testing-library/react'
import '@testing-library/jest-dom/vitest'

// `find…` and `waitFor` wait for a briefing to load and to be drawn. A busy
// or a small computer needs more than the usual second for that.
configure({ asyncUtilTimeout: 10_000 })
