import type { Plugin } from 'vite';

// The `@mui/icons-material` barrel re-exports every icon the library ships —
// over 10,000 modules. Importing it costs far more than the icons are worth,
// and it costs that twice over:
//
// - Vitest runs its files through Vite's SSR module runner, which does not
//   prebundle dependencies, so every test file that renders a control
//   importing the barrel walks the whole set before its first assertion.
//   Measured per worker: 21s for the barrel, 0.4s for the entire
//   `@mui/material` barrel, under 40ms for anything else the suite imports.
// - The dev server prebundles it with esbuild into one 6 MB chunk, and the
//   page downloads and parses all of it before the first paint: 13 MB of
//   JavaScript for the app's first load, of which the icons are half.
//
// The package also exposes each icon on its own subpath (`exports['./*']` →
// `esm/<Name>.js`), which is what the production bundle ends up importing
// anyway. Rewriting the named imports to those subpaths makes a page or a
// worker load only the icons the app actually uses — 73 of them, project-wide
// — and takes the dev first load to 6 MB. The build is byte-for-byte the same
// (`mui` 425.41 kB, `index` 785.73 kB with and without this plugin), and the
// components are the real ones, so an assertion on a rendered icon path
// (`ArrayInput.test.tsx`) still pins the real icon.
//
// Two things this does not cover, both verified rather than assumed:
//
// - `tsc` still sees the barrel import, since the rewrite happens after it.
// - The dev dependency scanner reads sources before any plugin runs, so it
//   still prebundles the barrel into `node_modules/.vite` even though nothing
//   requests it. Leaving it out of the optimizer is not an option: the
//   unoptimized icons pull in a CommonJS `react-is` that Vite cannot serve as
//   an ES module, and the app does not boot.
const BARREL = '@mui/icons-material';
const IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*['"]@mui\/icons-material['"]\s*;?/g;

export const deepIconImports = (): Plugin => ({
    name: 'cozyui:deep-icon-imports',
    enforce: 'pre',
    transform(code, id) {
        if (id.includes('node_modules') || !code.includes(BARREL)) {
            return null;
        }
        // A type-only import (`import type { … }`) has no runtime presence and
        // the pattern below does not match it.
        const rewritten = code.replace(IMPORT_RE, (statement, names: string) => {
            const imports = names
                .split(',')
                .map((spec) => spec.trim())
                .filter(Boolean)
                .map((spec) => {
                    const [name, alias = name] = spec.split(/\s+as\s+/);
                    return `import ${alias.trim()} from '${BARREL}/${name.trim()}'`;
                });
            // The statement may span several lines; padding the replacement
            // back to the same line count keeps every later line — and so every
            // stack trace in a failing test — at its original number.
            const statementLines = statement.split('\n').length;
            return imports.join('; ') + '\n'.repeat(statementLines - 1);
        });
        return rewritten === code ? null : { code: rewritten, map: null };
    },
});
