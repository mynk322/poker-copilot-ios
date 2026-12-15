import { copyFile, mkdir } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const root = resolve(import.meta.dirname, '..')
const target = resolve(root, 'public/ocr')
await mkdir(target, { recursive: true })
const core = dirname(require.resolve('tesseract.js-core/package.json'))
await copyFile(require.resolve('tesseract.js/dist/worker.min.js'), resolve(target, 'worker.min.js'))
for (const variant of ['tesseract-core-lstm', 'tesseract-core-simd-lstm']) {
  for (const ext of ['wasm', 'wasm.js']) await copyFile(resolve(core, `${variant}.${ext}`), resolve(target, `${variant}.${ext}`))
}
const data = require('@tesseract.js-data/eng')
await copyFile(resolve(data.langPath, 'eng.traineddata.gz'), resolve(target, 'eng.traineddata.gz'))
console.log('Local OCR assets are ready. No external recognition service is used.')
