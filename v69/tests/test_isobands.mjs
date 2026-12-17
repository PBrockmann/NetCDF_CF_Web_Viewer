import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source = readFileSync(new URL('../isobands.js', import.meta.url), 'utf8');
const {uniqueCells}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const quad=[0,0,0,1,0,0,1,1,0,0,1,0];
const shifted=quad.map((v,i)=>i%3===0?v+360:v);
assert.deepEqual(uniqueCells([...quad,...shifted],[10,20],4,'linear'),{keep:[0],duplicates:1,degenerate:0,conflicts:1});
console.log('Duplicate tests passed');
