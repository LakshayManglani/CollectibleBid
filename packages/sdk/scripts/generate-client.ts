import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFromRoot } from 'codama';
import { rootNodeFromAnchor } from '@codama/nodes-from-anchor';
import { renderVisitor } from '@codama/renderers-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const sdkRoot = path.resolve(__dirname, '..');
const idlPath = path.resolve(sdkRoot, '../../target/idl/auction_platform.json');
const outDir = path.resolve(sdkRoot, 'src/generated');

const idl = JSON.parse(fs.readFileSync(idlPath, 'utf8'));
const codama = createFromRoot(rootNodeFromAnchor(idl));
codama.accept(renderVisitor(outDir, { deleteFolderBeforeRendering: true }));

console.log(`Generated Codama client at ${outDir}`);
