import { startQrConnect } from '@tencent-connect/qqbot-connector'
import { qrSessions } from '../../../../qr-sessions.ts'

export function qqScanSessions(
  connect = startQrConnect,
  failureMessage?: (error: Error) => string | undefined,
) {
  return qrSessions(connect, failureMessage)
}
