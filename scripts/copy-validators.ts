import {copyFile,mkdir,readdir} from 'node:fs/promises';

await mkdir('dist/generated',{recursive:true});
for (const file of await readdir('src/generated')) {
  if (/^validate-[a-z0-9-]+\.(?:js|d\.ts)$/.test(file))
    await copyFile('src/generated/'+file,'dist/generated/'+file);
}
