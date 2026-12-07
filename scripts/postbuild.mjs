// GitHub Pages SPA fallback: every unknown path serves index.html via 404.html
import { copyFileSync, writeFileSync, existsSync } from 'node:fs'
const dist = new URL('../dist/', import.meta.url)
copyFileSync(new URL('index.html', dist), new URL('404.html', dist))
if (!existsSync(new URL('.nojekyll', dist))) writeFileSync(new URL('.nojekyll', dist), '')
console.log('postbuild: 404.html + .nojekyll')
