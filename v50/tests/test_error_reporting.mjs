import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source = await readFile(new URL('../errorReporting.js', import.meta.url), 'utf8');
const {statusError, unwrapCalculation} = await import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
for (const message of ['Unknown variable: BATHY', 'Variable already exists or reserved name: bathy_mask']) {
    const traceback = `Traceback (most recent call last):\n  File "<exec>", line 1\nValueError: ${message}\n`;
    assert.equal(statusError(new Error('PythonError: ' + traceback)), message);
    try { unwrapCalculation(JSON.stringify({ok:false, message, traceback})); assert.fail(); }
    catch (error) { assert.equal(statusError(error), message); assert.equal(error.pythonTraceback, traceback); }
}
assert.deepEqual(unwrapCalculation('{"ok":true,"result":{"reads":2}}'), {reads:2});
assert.equal(statusError(new Error('OPeNDAP: HTTP 503')), 'OPeNDAP: HTTP 503');
console.log('Error reporting checks passed');
