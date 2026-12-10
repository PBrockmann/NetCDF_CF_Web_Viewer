// Exercise the actual update callback with mocked rendering dependencies.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../main.js'), 'utf8');
const callback = source.match(/window\.updateScalars = async function\(values\) \{[\s\S]*?\n\};/)[0];
(async () => {
    const calls = [];
    const context = {window: {}, rawValues: null, levelSettings: {pending: true},
        initializeLevels() { context.levelSettings.pending = false; },
        refreshScalars(refresh) { calls.push(refresh); }, win: {async render() {}}};
    vm.createContext(context);
    vm.runInContext(callback, context);
    await context.window.updateScalars([0, 10, 20]);
    assert.deepEqual(Array.from(context.rawValues), [0, 10, 20]);
    await context.window.updateScalars([1, 11, 21]);
    assert.deepEqual(calls, [true, false]);
    console.log('Scalar refresh regression passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
