// Node ESM resolve hook: lets tools import src modules that use extensionless relative imports
// ('./x' → './x.ts', and directory imports './dir' → './dir/index.ts').
import { register } from 'node:module';
const hook = `
export async function resolve(spec, ctx, next) {
  try { return await next(spec, ctx); } catch (e) {
    if (!spec.startsWith('.') || /[.](?:[cm]?[jt]s|json)$/.test(spec)) throw e;
    try { return await next(spec + '.ts', ctx); } catch { return next(spec + '/index.ts', ctx); }
  }
}`;
register('data:text/javascript,' + encodeURIComponent(hook));
