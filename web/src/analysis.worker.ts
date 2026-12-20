/// <reference lib="webworker" />
import { analyze } from './engine'
// A quick estimate first, then an exact count (or a much larger simulation) for the same table.
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ id: data.id, result: analyze(data.table), final: !data.precise })
    if (data.precise) self.postMessage({ id: data.id, result: analyze(data.table, 4500, Math.random, true), final: true })
  } catch (error) { self.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'Analysis could not finish.', final: true }) }
}
