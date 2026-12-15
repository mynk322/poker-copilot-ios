import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { gzipSync } from 'node:zlib'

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
await copyFile(resolve(data.langPath, '../4.0.0_best_int/eng.traineddata.gz'), resolve(target, 'eng.traineddata.gz'))
const runtime = resolve(root, 'node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')
await writeFile(resolve(root, 'public/recognition/runtime.wasm.bin'), gzipSync(await readFile(runtime)))
console.log('Local recognition assets are ready. No external recognition service is used.')
