import katex from 'katex';
import 'katex/dist/katex.min.css';

/** Replaces $$display$$ and $inline$ segments in trusted (developer-authored) HTML with KaTeX markup. */
export function renderMath(html: string): string {
  const r = (tex: string, displayMode: boolean) =>
    katex.renderToString(tex, { displayMode, throwOnError: false, output: 'html' });
  return html
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, tex: string) => r(tex, true))
    .replace(/\$([^$]+?)\$/g, (_m, tex: string) => r(tex, false));
}

export function texToHtml(tex: string): string {
  return katex.renderToString(tex, { throwOnError: false, output: 'html' });
}
