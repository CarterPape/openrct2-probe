// The deferred-reply transport primitive behind the `exec` command (pape-doc 0008). A synchronous handleLine → socket.write loop can't answer a command whose result only lands on a *later* game tick (executeAction's callback), so exec returns the DEFERRED sentinel instead of a reply, and the callback writes the real reply when it fires.
// Deliberately dependency-free — no protocol.ts import — so it stays a clean transport concern with no import cycle. The command layer decides *what* to defer; this file only carries the "defer this" signal and the one-shot write guard.

// The "reply deferred" sentinel dispatch/handleLine return in place of a Reply. A FROZEN OBJECT, not a Symbol, on purpose: an object literal is assignable to Reply (Record<string, unknown>), so dispatch/handleLine keep their plain `Reply` return type and every existing protocol.test.ts assertion (e.g. `reply.error`) still typechecks with no cast — a Symbol would force a `Reply | typeof DEFERRED` union and break those accesses. It's a module singleton, distinguished by reference identity (`reply === DEFERRED`), never constructed elsewhere, and the socket loop never writes it (it recognises it and holds the reply open instead).
export const DEFERRED = Object.freeze({ deferred: true });

// Wrap a raw responder (the socket write) into a ONE-SHOT: it forwards the first reply and ignores every later call. Guards the NDJSON socket against a double-write if a game callback ever fires twice, and is the seam a bridge-level timeout would layer onto later (timeout and callback both call settle; first wins). Generic so it needs no Reply import, keeping this file cycle-free.
export function makeDeferredResponder<T>(
    respond: (reply: T) => void,
): (reply: T) => void {
    let settled = false;
    return (reply) => {
        if (settled) return;
        settled = true;
        respond(reply);
    };
}
