import { startQrConnect } from '@tencent-connect/qqbot-connector';
import { qrSessions } from "../../../../qr-sessions.js";
export function qqScanSessions(connect = startQrConnect, failureMessage) {
    return qrSessions(connect, failureMessage);
}
