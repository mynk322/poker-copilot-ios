/// <reference lib="webworker" />
import { analyze } from './engine'
self.onmessage = ({ data }) => {
  try { self.postMessage({ id: data.id, result: analyze(data.table) }) }
  catch (error) { self.postMessage({ id: data.id, error: error instanceof Error ? error.message : 'Analysis could not finish.' }) }
}
