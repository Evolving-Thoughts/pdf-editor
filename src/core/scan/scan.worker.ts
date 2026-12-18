import { answerScan, type ScanRequest } from './scanWorker'

self.onmessage = (event: MessageEvent<ScanRequest>) => {
  const reply = answerScan(event.data)
  self.postMessage(reply, { transfer: reply.kind === 'warp' ? [reply.image.data.buffer] : [] })
}
