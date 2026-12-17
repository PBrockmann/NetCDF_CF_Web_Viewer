// Keep detailed diagnostics in the console, not in the Status panel.
export function statusError(error) {
    const message = String(error?.message ?? error);
    // CF rejection summaries are user-facing diagnostics, not tracebacks.
    if (/^No displayable variable found\.(?:\r?\n|$)/.test(message)) {
        return message.trim();
    }
    if (/Traceback \(most recent call last\):|PythonError:/.test(message)) {
        const lines = message.trim().split(/\r?\n/);
        const last = lines[lines.length - 1].trim();
        const match = last.match(/^(?:ValueError|SyntaxError|ZeroDivisionError|IndexError|KeyError|TypeError|RuntimeError|OSError):\s*(.+)$/);
        return match ? match[1] : 'Python execution failed. See browser console for details.';
    }
    return message.replace(/\s*\r?\n[\s\S]*$/, '').trim() || 'Unexpected error. See browser console for details.';
}

export function unwrapCalculation(response) {
    const payload = JSON.parse(response);
    if (payload.ok) return payload.result;
    const error = new Error(payload.message);
    error.pythonTraceback = payload.traceback;
    throw error;
}
