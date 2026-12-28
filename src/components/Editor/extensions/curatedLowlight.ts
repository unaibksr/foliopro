import { createLowlight } from 'lowlight';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import css from 'highlight.js/lib/languages/css';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import latex from 'highlight.js/lib/languages/latex';
import markdown from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';

/**
 * Curated ~15 study & dev languages only (avoids bundling ~190 highlight.js grammars).
 */
export const curatedLowlight = createLowlight({
  bash,
  c,
  cpp,
  css,
  go,
  java,
  javascript,
  json,
  latex,
  markdown,
  python,
  rust,
  sql,
  typescript,
  xml,
});

curatedLowlight.registerAlias('javascript', ['js', 'jsx']);
curatedLowlight.registerAlias('typescript', ['ts', 'tsx']);
curatedLowlight.registerAlias('python', ['py']);
curatedLowlight.registerAlias('bash', ['sh', 'shell']);
curatedLowlight.registerAlias('xml', ['html', 'svg']);
curatedLowlight.registerAlias('latex', ['tex']);
curatedLowlight.registerAlias('cpp', ['c++']);
