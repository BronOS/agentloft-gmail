// What the tracker was asked to open, for a spec to read, and the press on Mail.
import { view } from '/sdk/1/view.js'

await view.ready
document.getElementById('mail').addEventListener('click', () => view.request({ do: 'mail' }).catch(() => {}))
let asked = null
// The page may be there before its backend knows what it was opened for.
while (!(asked = await view.request({ do: 'asked' }))) await new Promise((go) => setTimeout(go, 50))
document.getElementById('asked').textContent = JSON.stringify(asked)
