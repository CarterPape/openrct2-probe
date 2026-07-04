// A bounded FIFO holding the `trace` command's action-observer entries (pape-doc 0006). Pure and game-agnostic — it only stores records and hands them back — so it's unit-tested in Node, while the live `context.subscribe` that feeds it stays in protocol.ts.
// Bounded so a long-running trace can't balloon memory: at capacity the oldest entry is dropped. A trace is a recent-activity window, and dropping-oldest keeps the newest actions — the ones you just drove and actually want to read.

export interface TraceBuffer<T> {
    push(entry: T): void;
    // Return every buffered entry (oldest first) and clear the buffer in one shot, so a drain both reads and resets.
    drain(): T[];
    readonly size: number;
}

export function createTraceBuffer<T>(cap: number): TraceBuffer<T> {
    const entries: T[] = [];
    return {
        push(entry) {
            entries.push(entry);
            if (entries.length > cap) entries.shift();
        },
        // splice(0, len) removes and returns all entries in a fresh array — the returned copy is the drained batch, and `entries` is left empty.
        drain() {
            return entries.splice(0, entries.length);
        },
        get size() {
            return entries.length;
        },
    };
}
