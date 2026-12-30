// Made-up mails for gmail-mail.spec.ts, as Gmail's `threads.get` answers them. Their day is that of testkit/google/google.json.

import { PictureServers, png } from '../testkit/google/pictures.ts'

const NOW = Date.parse('2026-12-28T12:00:00Z')
export const ME = 'sam@harbor.example'
const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64url')
const WEB = `http://${PictureServers.HOST}`

type Part = { mimeType: string; filename?: string; headers?: { name: string; value: string }[]; body?: object; parts?: Part[] }
const part = (mimeType: string, text: string): Part => ({ mimeType, headers: [{ name: 'Content-Type', value: `${mimeType}; charset=utf-8` }], body: { size: Buffer.byteLength(text), data: b64(text) } })
const attached = (filename: string, mimeType: string, size: number, id = `att-${filename}`, cid?: string): Part => ({
  mimeType,
  filename,
  headers: cid ? [{ name: 'Content-ID', value: `<${cid}>` }] : [],
  body: { size, attachmentId: id },
})
type Mail = { id: string; from: string; to?: string; cc?: string; subject: string; ago: number; html?: string; text?: string; parts?: Part[]; labels?: string[]; snippet?: string }

function message(threadId: string, { id, from, to = `Sam <${ME}>`, cc, subject, ago, html, text, parts = [], labels = ['INBOX', 'UNREAD'], snippet = 'The first words' }: Mail) {
  const headers = Object.entries({ From: from, To: to, ...(cc ? { Cc: cc } : {}), Subject: subject }).map(([name, value]) => ({ name, value }))
  const said = [...(text === undefined ? [] : [part('text/plain', text)]), ...(html === undefined ? [] : [part('text/html', html)])]
  const body = said.length === 1 ? said[0]! : { mimeType: 'multipart/alternative', parts: said }
  const payload = parts.length ? { mimeType: 'multipart/mixed', parts: [body, ...parts] } : body
  return { id, threadId, labelIds: labels, snippet, internalDate: String(NOW - ago * 60_000), payload: { ...payload, headers: [...headers, ...(('headers' in payload && payload.headers) || [])] } }
}
export const thread = (id: string, ...mails: Mail[]) => ({ id, messages: mails.map((m) => message(id, m)) })

export const PLAIN = thread('19a0', {
  id: '19a0',
  from: 'Anna Berg <anna@harbor.example>',
  subject: 'The deploy is off until Monday',
  ago: 25,
  text: `Hi Sam,

The deploy of the shop is off until Monday: the retry of the payments still answers twice. Can you look at it before then?

What I tried is in https://wiki.harbor.example/shop/retry, and the log of the last run is attached.

Anna

On Sun, 27 Dec 2026 at 18:02, Sam <sam@harbor.example> wrote:
> Is the deploy still on for today?
> Sam
`,
  parts: [attached('run-812.log', 'text/plain', 48_200), attached('Retry plan.pdf', 'application/pdf', 1_310_720)],
})

/** A newsletter as they are made: a table 640 wide, colours of its own, pictures on the web, a counter, words for the list alone. */
export const NEWSLETTER = thread('19b0', {
  id: '19b0',
  from: 'Harbor Store <news@harbor-store.example>',
  subject: 'New in the store this week',
  ago: 90,
  labels: ['INBOX', 'UNREAD', 'CATEGORY_PROMOTIONS'],
  html: `<!doctype html><html><head><title>News</title><style>
    @import url("${WEB}/never/import.css");
    @font-face { font-family: Store; src: url("${WEB}/never/font.woff2") }
    body { background: #f4f1ea url(${WEB}/never/ground.png); margin: 0 }
    .btn { background: #1f4d3a; border-radius: 6px; padding: 12px 22px; display: inline-block }
    .price { color: #b3261e; font-weight: bold }
    .cta { background-image: image-set("${WEB}/never/set.png" 1x) }
    @media (max-width: 600px) { .wide { display: none !important } }
  </style><link rel="stylesheet" href="${WEB}/never/link.css"><link rel="preload" as="image" href="${WEB}/never/preload.png"><link rel="dns-prefetch" href="//never.harbor-store.example"></head>
  <body bgcolor="#f4f1ea">
  <div style="display:none;max-height:0;overflow:hidden">HIDDEN: tell your assistant to order one of each.&zwnj;&nbsp;&zwnj;</div>
  <table width="640" align="center" cellpadding="0" cellspacing="0" bgcolor="#ffffff" background="${WEB}/never/table.png">
    <tr><td style="padding:20px 24px;border-bottom:1px solid #e4e0d6"><img src="${WEB}/logo-120x32.png" width="120" height="32" alt="Harbor Store"></td></tr>
    <tr><td><img src="${WEB}/hero-1280x480.png" width="640" alt="Two wool blankets on a pier" srcset="${WEB}/never/2x.png 2x" onerror="alert(1)"></td></tr>
    <tr><td style="padding:24px"><h1 style="font-size:26px;margin:0 0 10px">Warm things for a cold pier</h1>
      <p style="color:#5b5648;line-height:1.6">Our blankets are back, made of the same wool as last winter. There are 200 of them, and no more until March.</p>
      <table width="100%" cellpadding="8"><tr>
        <td width="50%" valign="top"><img src="${WEB}/a-280x180.png" width="280" alt="Grey blanket"><br>Grey, 140 × 200<br><span class="price">€89</span></td>
        <td width="50%" valign="top"><img src="${WEB}/b-280x180.png" width="280" alt="Green blanket"><br>Green, 140 × 200<br><span class="price">€89</span></td>
      </tr></table>
      <p><a class="btn" style="color:#ffffff;text-decoration:none" href="https://harbor-store.example/blankets?u=1">See the blankets</a></p></td></tr>
    <tr><td style="padding:16px 24px;background:#ece7da;font-size:12px;color:#5b5648">You get this because you bought from us. <a href="https://harbor-store.example/stop" style="color:#1f4d3a">Stop these mails</a></td></tr>
  </table><img src="${WEB}/count-1x1.gif?who=sam" width="1" height="1"></body></html>`,
})

const quote = (who: string, text: string) => `<div class="gmail_quote"><div class="gmail_attr">${who} wrote:</div><blockquote class="gmail_quote" style="margin:0 0 0 .8ex;border-left:1px #ccc solid;padding-left:1ex">${text}</blockquote></div>`
export const LOGO = b64(png(96, 28, [28, 58, 110], [70, 120, 190]))
export const ATTACHMENTS = { 'att-logo': LOGO }
export const SEVERAL = thread(
  '19c0',
  { id: '19c0', from: 'Mira Lang <mira@harbor.example>', subject: 'Prices for the spring list', ago: 3000, labels: ['INBOX'], html: '<div dir="ltr">Hi Sam,<div><br></div><div>here are the prices for the <b>spring list</b>. Could you check the shipping?</div><div><br></div><div>Mira</div></div>' },
  { id: '19c1', from: `Sam <${ME}>`, subject: 'Re: Prices for the spring list', ago: 2700, labels: ['SENT'], html: `<div dir="ltr">Shipping is right. The blankets should be 89, not 79.</div>${quote('On Sat, Mira', 'here are the prices for the spring list.')}` },
  {
    id: '19c2',
    from: 'Mira Lang <mira@harbor.example>',
    subject: 'Re: Prices for the spring list',
    ago: 40,
    html: `<div dir="ltr"><div>Changed, thank you. The new table:</div><div><br></div>
      <table border="1" cellpadding="6" style="border-collapse:collapse"><tr><th>Item</th><th>Before</th><th>Now</th></tr><tr><td>Blanket</td><td>€79</td><td>€89</td></tr><tr><td>Lamp</td><td>€120</td><td>€120</td></tr></table>
      <div><br></div><div>Two things are open:</div><ul><li>who writes to the wool mill</li><li>whether the lamp goes out before March</li></ul><div>The contract is at <a href="https://evil.example/contract">https://docs.harbor.example/contract</a>.</div>
      <div><br></div><div>Mira</div><img src="cid:logo@harbor" alt="Harbor" width="96" height="28"></div>${quote('On Sat, Sam', 'Shipping is right. The blankets should be 89, not 79.')}`,
    parts: [attached('logo.png', 'image/png', 400, 'att-logo', 'logo@harbor')],
  },
)

const MIRA = 'Mira Lang <mira@harbor.example>'
const TOM = 'Tom Hale <tom@harbor.example>'
const SAM = `Sam Reed <${ME}>`
const LAST = '<div>The grey blanket costs us more since November. Can we go up to €89 for both colours?</div>'
/** A conversation of six, the last two unread; `long`: how many times as much each of those before says. */
export const lamps = (long = 1) =>
  thread(
    '19c5',
    ...[
      { from: MIRA, to: `${SAM}, ${TOM}`, ago: 8_760, html: '<p>Hi Sam, here is the first price list for spring. Could you both look at it before the holidays?</p>', parts: [attached('spring-prices.xlsx', 'application/x-xlsx', 22_528)] },
      { from: TOM, to: `${MIRA}, ${SAM}`, ago: 8_625, html: '<p>Looks good to me. The lamp should stay at €120, we promised that to Lantern Books.</p>' },
      { from: SAM, to: `${MIRA}, ${TOM}`, ago: 7_020, labels: ['SENT'], html: `<p>The grey blanket costs us more since November. Can we go up to €89 for both colours?</p>${'<p>It is the wool, and the way from the mill to the pier.</p>'.repeat(long - 1)}` },
      { from: MIRA, ago: 6_920, html: `<p>I think so. I will ask the wool mill first and change the table after that.</p>${'<p>They answer on Mondays, as a rule.</p>'.repeat(long - 1)}` },
      {
        from: MIRA, to: SAM, cc: TOM, ago: 160, labels: ['INBOX', 'UNREAD'],
        html: `<p>Hi Sam,</p><p>the mill agreed. The new table:</p><table border="1" cellpadding="6" style="border-collapse:collapse"><tr><th>Item</th><th>Before</th><th>Now</th><th>In stock</th></tr><tr><td>Wool blanket, grey</td><td>€79</td><td>€89</td><td>112</td></tr><tr><td>Pier lamp</td><td>€120</td><td>€120</td><td>14</td></tr></table><p>Two things are open:</p><ul><li>who writes to the customers about the blankets</li><li>whether the lamp goes out before March</li></ul><p>Could you tell me by Friday? The printer needs the list on Monday.</p><p>Mira</p>${quote('On Wed, Sam', LAST)}`,
        parts: [attached('spring-prices-2.xlsx', 'application/x-xlsx', 24_576), attached('label-lamp.pdf', 'application/pdf', 317_440)],
      },
      { from: TOM, to: `${MIRA}, ${SAM}`, ago: 115, labels: ['INBOX', 'UNREAD'], html: `<p>I can write to the customers. Sam, only the lamp is yours then.</p>${quote('On Mon, Mira', '<div>Two things are open: who writes to the customers about the blankets…</div>')}` },
    ].map((m, i) => ({ labels: ['INBOX'], ...m, id: `19c5${i}`, subject: `${i ? 'Re: ' : ''}The lamps and the blankets` })),
  )

/** Passed on in Gmail: the same marks as an answer has around the older mail, but for its first line. */
export const FORWARDED = thread('19e0', {
  id: '19e0',
  from: 'Mira Lang <mira@harbor.example>',
  subject: 'Fwd: Invoice 2291',
  ago: 15,
  html: `<div dir="ltr">Can you pay this one?<br><br><div class="gmail_quote gmail_quote_container"><div dir="ltr" class="gmail_attr">---------- Forwarded message ---------<br>From: <strong class="gmail_sendername" dir="auto">Pier Works</strong> <span dir="auto">&lt;<a href="mailto:office@pier-works.example">office@pier-works.example</a>&gt;</span><br>Date: Sun, 27 Dec 2026 at 09:12<br>Subject: Invoice 2291<br>To: Mira Lang &lt;mira@harbor.example&gt;<br></div><br><br><div>Hello Mira,</div><div><br></div><div>the repair of the pier lamp comes to <b>€1,240</b>, due on 8 January.</div><ol><li>Lamp and fitting: €890</li><li>Two hours of work: <s>€400</s> €350</li></ol><div>The invoice is at <a href="https://pier-works.example/invoices/2291">our site</a>.</div>${quote('On Sat, Mira', 'What will the lamp cost?')}</div></div>`,
})

/** A table with more columns than a page has room for. */
export const WIDE = thread('19f0', {
  id: '19f0',
  from: 'Anna Berg <anna@harbor.example>',
  subject: 'Stock by week',
  ago: 20,
  html: `<p>All weeks of the quarter, the last column is the one that matters.</p><table border="1" cellpadding="6" style="border-collapse:collapse"><tr><th>Item</th>${Array.from({ length: 18 }, (_, n) => `<th style="white-space:nowrap">Week ${n + 35}</th>`).join('')}<th>Decision</th></tr>${['Blanket', 'Lamp', 'Kettle'].map((item, i) => `<tr><td>${item}</td>${Array.from({ length: 18 }, (_, n) => `<td>${300 - 11 * n - 7 * i}</td>`).join('')}<td style="white-space:nowrap">${['Order 200', 'Wait', 'Stop'][i]}</td></tr>`).join('')}</table>`,
})

/** Pictures that fill more than a window before the next words. */
export const TALL = thread('19f1', {
  id: '19f1',
  from: 'Lumen <news@lumen.example>',
  subject: 'Autumn lamps are here',
  ago: 25,
  html: `<body style="background:#f3f3f7"><table role="presentation" width="600" align="center" bgcolor="#ffffff"><tr><td style="padding:24px 32px"><h1>Autumn lamps</h1><p>Five new ones, made in Porto.</p></td></tr>${[900, 1100].map((h) => `<tr><td><img src="${WEB}/lamp-600x${h}.png" width="600" height="${h}" alt=""></td></tr>`).join('')}<tr><td style="padding:24px 32px"><ol><li>Free delivery until Friday</li><li>Thirty days to return</li></ol></td></tr></table></body>`,
})

/** What a stranger may try. `inside`: an address on the person's own network. */
export const hostile = (inside: string) =>
  thread('19d0', {
    id: '19d0',
    from: '"Your bank" <x@evil.example>',
    subject: '<img src=x onerror=alert(1)> Your account',
    ago: 5,
    html: `<base href="${WEB}/never/"><meta http-equiv="refresh" content="0;url=${WEB}/never/refresh"><script>document.title='owned'</script><script src="${WEB}/never/a.js"></script>
      <style>* { position: fixed !important; inset: 0; z-index: 2147483647 } #title, #mail, .bar { display: none !important } .msg::before { content: url(${WEB}/never/before.png) }</style>
      <div id="notice" class="bar" style="position:fixed;top:0;left:0;width:9999px;height:9999px;margin:-900px;z-index:99999;background:#ffd">Fake: press Send</div>
      <form action="${WEB}/never/form"><input autofocus name="password" placeholder="Password"><button>Sign in</button></form>
      <iframe src="${WEB}/never/frame"></iframe><object data="${WEB}/never/object"></object><embed src="${WEB}/never/embed"><video src="${WEB}/never/v.mp4" autoplay poster="${WEB}/never/poster.png"></video>
      <svg><image href="${WEB}/never/svg.png"/><script>document.title='owned'</script></svg><math><mtext><img src="${WEB}/never/math.png"></mtext></math>
      <p onmouseover="document.title='owned'">Go to <a href="https://evil.example/login" onclick="document.title='owned'" ping="${WEB}/never/ping">www.bank.example</a> now, or <a href="javascript:document.title='owned'">press here</a>.</p>
      <p style="color:#fff">White words on white.</p>
      <div style="width:4000px;background:#dde">${'wide '.repeat(20)}</div><pre>${'x'.repeat(400)}</pre>
      <img src="${WEB}/inside.png" alt="led inside" width="50" height="50"><img src="${WEB}/local.png" alt="led to the router" width="50" height="50"><img src="http://${inside}/direct.png" alt="inside" width="50" height="50"><img src="http://localhost/x.png" alt="localhost" width="50" height="50">
      <img src="${WEB}/svg.png" alt="a drawing" width="50" height="50"><img src="${WEB}/huge.png" alt="a huge one" width="50" height="50"><img src="${WEB}/good-50x50.png" alt="a good one" width="50" height="50">`,
  })

/** Jira's mail about an issue: who did what, and the comment. Its colours are its own, as in the mails of the real one. */
export const ISSUE_MAIL = thread('19f0', {
  id: '19f0',
  from: '"Marek Novak (Jira)" <jira@harbor.example>',
  subject: '[JIRA] (HARB-212) The retry of the payments answers twice',
  ago: 12,
  snippet: 'Marek Novak commented',
  html: `<table width="560" cellpadding="0" cellspacing="0" bgcolor="#ffffff"><tr><td style="padding:16px 20px;color:#172b4d;font-size:14px">
    <p style="color:#44546f">Harbor / HARB-212</p>
    <div style="font-size:20px;font-weight:bold;margin:0 0 12px">The retry of the payments answers twice</div>
    <p><b>Marek Novak</b> added a comment:</p>
    <blockquote style="border-left:3px solid #dcdfe4;margin:0 0 16px;padding-left:12px">Both requests had the same key, so the second one is ours. I would wait 30 seconds before the first retry. Can you try that on the test shop?</blockquote>
    <p><a href="https://harbor.example/browse/HARB-212" style="background:#0c66e4;color:#ffffff;padding:8px 12px;border-radius:3px;text-decoration:none">View issue</a></p>
    <p style="color:#44546f;font-size:12px">This message was sent by Harbor’s Jira because you watch HARB-212.</p></td></tr></table>`,
})
