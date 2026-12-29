import type { BuildResult } from 'esbuild';

export function bundle(outfile: string): Promise<BuildResult<{ metafile: true }>>;
