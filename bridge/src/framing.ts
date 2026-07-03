// Pure NDJSON frame splitter — the TCP-stream half of the bridge, extracted so it can be tested with adversarial chunk boundaries without a live socket (pape-doc 0004).
// TCP is a byte stream with no message boundaries, so one 'data' event may carry a partial line or several lines. Callers carry `rest` across calls and re-feed it with the next chunk.

// Given the carried-over buffer and a new chunk, return every complete, trimmed, non-empty line plus the unterminated remainder to carry forward.
// Lines are split on "\n", trimmed, and empty/whitespace-only lines are dropped — matching what the socket handler did inline.
export function feed(
    buffer: string,
    chunk: string,
): { lines: string[]; rest: string } {
    let rest = buffer + chunk;
    const lines: string[] = [];
    let newline = rest.indexOf("\n");
    while (newline !== -1) {
        const line = rest.slice(0, newline).trim();
        rest = rest.slice(newline + 1);
        if (line.length > 0) lines.push(line);
        newline = rest.indexOf("\n");
    }
    return { lines, rest };
}
