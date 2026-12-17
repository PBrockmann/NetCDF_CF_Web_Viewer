// Verify the original compact cell mapping after shared mesh cleanup.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../main.js'), 'utf8');
const context = {};
vm.createContext(context);
vm.runInContext(source.match(/function originalCellIds\(poly, count\) \{[\s\S]*?\n\}/)[0], context);
const poly = ids => ({getNumberOfCells: () => ids.length,
    getCellData: () => ({getArray: () => ({getTuple1: i => ids[i]})})});
assert.deepEqual(Array.from(context.originalCellIds(poly([2,0]),3)),[2,0]);
assert.throws(()=>context.originalCellIds(poly([3]),3),/Invalid original/);
assert.throws(()=>context.originalCellIds(poly([-1]),3),/Invalid original/);
console.log('Shared mesh cell mapping checks passed');
