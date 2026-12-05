// Shared by the tests: the shipped levels, in index order.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const levelsDir = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'levels');
const index = JSON.parse(readFileSync(join(levelsDir, 'index.json'), 'utf8'));
export const allLevels = index.groups.flatMap((g) => g.levels.map((f) => ({ group: g.id, file: f })));
export const readLevel = (file) => JSON.parse(readFileSync(join(levelsDir, file), 'utf8'));
