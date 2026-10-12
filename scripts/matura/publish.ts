import { cpSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { DATA_DIR } from './fetch.ts'

/**
 * Puts the built Matura catalog and images into dist-web/matura/, for the Worker
 * to serve through its API. Run by dev:web and deploy only — never by
 * build:android, so the images stay out of the phone app.
 */
const source = join(DATA_DIR, 'out')
if (existsSync(source)) {
  cpSync(source, join(import.meta.dirname, '../../dist-web/matura'), { recursive: true })
} else {
  console.warn(
    '[matura] Nothing to publish yet: run npm run matura:fetch and npm run matura:build first.'
  )
}
