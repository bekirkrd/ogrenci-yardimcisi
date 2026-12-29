// Offline syntax-tree checks. Never print source text or environment values.
const ts = require('../apps/api/node_modules/typescript');
const fs = require('node:fs');
const path = require('node:path');
let count=0, rejected=0;
function scan(file){
  if(fs.statSync(file).isDirectory()){
    for (const child of fs.readdirSync(file)) scan(path.join(file,child));
    return;
  }
  if(!/\.tsx?$/.test(file)) return;
  count++;
  const tree=ts.createSourceFile(file,fs.readFileSync(file,'utf8'),ts.ScriptTarget.Latest,true);
  function visit(node) {
    // The rate limiter invokes Redis with a constant Lua string and bound keys.
    if (ts.isIdentifier(node) && node.text==='eval' && path.basename(file)==='redis.service.ts' &&
      ts.isPropertyAccessExpression(node.parent) && node.parent.expression.getText()==='this.client' &&
      ts.isCallExpression(node.parent.parent) && ts.isStringLiteral(node.parent.parent.arguments[0])) return;
    if (ts.isIdentifier(node) && ['eval','dangerouslySetInnerHTML','innerHTML','outerHTML','insertAdjacentHTML','$queryRawUnsafe','$executeRawUnsafe','execSync'].includes(node.text)) {
      console.error(file,tree.getLineAndCharacterOfPosition(node.getStart()).line+1,node.text);
      rejected++;
    }
    ts.forEachChild(node,visit);
  }
  visit(tree);
}
for(const dir of ['apps/api/src','apps/web/src','packages/shared/src']) scan(dir);
console.log({count,rejected});
process.exitCode=rejected?1:0;
