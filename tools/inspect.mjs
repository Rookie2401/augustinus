import fs from 'node:fs';
const f = process.argv[2]; const s = fs.readFileSync(f,'utf8');
const tags = {}; for (const m of s.matchAll(/<([A-Za-z:]+)((?:\s+[\w:]+="[^"]*")*)\s*\/?>/g)) { let k=m[1]; const a=[...m[2].matchAll(/([\w:]+)="([^"]*)"/g)].filter(x=>['type','subtype','unit','rend','place','resp'].includes(x[1])).map(x=>x[1]+'='+x[2]).join(','); k+=a?`[${a}]`:''; tags[k]=(tags[k]||0)+1; }
console.log(Object.entries(tags).sort((a,b)=>b[1]-a[1]).map(([k,v])=>v+' '+k).join('\n'));
// per-book structure
const re=/<div n="([^"]*)" subtype="(\w+)" type="textpart">|<milestone n="([^"]*)" unit="(\w+)"\/>/g;
let book=null; const books={};
for (const m of s.matchAll(re)) { if (m[2]==='book'){book=m[1];books[book]={divs:{},ms:{}};} else if(m[2]){(books[book].divs[m[2]]??=[]).push(m[1]);} else {(books[book].ms[m[4]]??=[]).push(m[3]);} }
for (const [b,v] of Object.entries(books)) { console.log('BOOK',b, Object.entries(v.divs).map(([k,a])=>`${k}:${a.length}[${a[0]}..${a.at(-1)}]`).join(' '), '| ms', Object.entries(v.ms).map(([k,a])=>`${k}:${a.length}[${a[0]}..${a.at(-1)}]`).join(' ')); }
