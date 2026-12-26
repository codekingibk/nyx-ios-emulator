/**
 * Tiny one-shot handoff slots used when one app asks another app to open with context
 * (Contacts → Phone / Messages / Mail). The target app consumes the request on mount.
 */

export interface DialRequest {
  name: string;
  phone: string;
}

export interface ComposeRequest {
  to: string;
  name?: string;
}

let pendingDial: DialRequest | null = null;
let pendingMessage: ComposeRequest | null = null;
let pendingMail: ComposeRequest | null = null;

export function requestDial(req: DialRequest): void {
  pendingDial = req;
}

export function consumeDial(): DialRequest | null {
  const d = pendingDial;
  pendingDial = null;
  return d;
}

export function requestMessage(req: ComposeRequest): void {
  pendingMessage = req;
}

export function consumeMessage(): ComposeRequest | null {
  const d = pendingMessage;
  pendingMessage = null;
  return d;
}

export function requestMail(req: ComposeRequest): void {
  pendingMail = req;
}

export function consumeMail(): ComposeRequest | null {
  const d = pendingMail;
  pendingMail = null;
  return d;
}
