// E-mail templates (PL / EN / RU) in the Maksikon identity + Resend sender.
// Colours: Kobalt #124BF2, Grafit #191C20, Aluminium #BCC1C2, Papier #F3F1EB.

import { PANEL_URL, SITE_URL } from './http.ts'

export type Lang = 'pl' | 'en' | 'ru'
export type Ctx = {
  company: { name: string; street: string; postal: string; city: string; nip: string; regon: string }
  phone: string | null
  email: string | null
}
type D = Record<string, any>

const K = '#124BF2', G = '#191C20', AL = '#BCC1C2', P = '#F3F1EB', MUTED = '#5B6067'
const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif"

export const esc = (s: unknown) =>
  String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

const LOCALE: Record<Lang, string> = { pl: 'pl-PL', en: 'en-GB', ru: 'ru-RU' }
export function fmtDate(iso: string | null | undefined, lang: Lang, withTime = true) {
  if (!iso) return '—'
  const d = new Date(iso)
  const s = d.toLocaleString(LOCALE[lang], {
    timeZone: 'Europe/Warsaw', weekday: 'long', day: 'numeric', month: 'long',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
  return s.charAt(0).toUpperCase() + s.slice(1)
}
export const fmtMoney = (n: unknown) =>
  n == null || n === '' ? '—' : `${Number(n).toLocaleString('pl-PL', { maximumFractionDigits: 2 })} zł`

const sitePath = (lang: Lang, p: string) => `${SITE_URL}${lang === 'pl' ? '' : '/' + lang}${p}`
const statusUrl = (lang: Lang, number: string, token?: string) =>
  sitePath(lang, `/status/?n=${encodeURIComponent(number)}${token ? `&t=${encodeURIComponent(token)}` : ''}`)
const orderUrl = (l: Lang, d: D) => statusUrl(l, d.number, d.token)

// ───────────────────────── layout ─────────────────────────
type Block =
  | { t: 'p'; html: string }
  | { t: 'rows'; rows: [string, string][] }
  | { t: 'code'; items: [string, string][] }
  | { t: 'btn'; href: string; label: string; tone?: 'dark' | 'blue' }
  | { t: 'note'; html: string }
  | { t: 'steps'; items: string[] }

function block(b: Block): string {
  switch (b.t) {
    case 'p':
      return `<p style="margin:0 0 16px;font:400 16px/1.6 ${FONT};color:${G}">${b.html}</p>`
    case 'note':
      return `<p style="margin:16px 0 0;font:400 14px/1.6 ${FONT};color:${MUTED}">${b.html}</p>`
    case 'rows':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px;background:${P};border-radius:16px">
${b.rows.filter(([, v]) => v && v !== '—').map(([k, v], i) => `<tr><td style="padding:14px 18px;${i ? `border-top:1px solid #E4E2DA;` : ''}font:600 12px/1.4 ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${MUTED};width:38%;vertical-align:top">${esc(k)}</td><td style="padding:14px 18px;${i ? `border-top:1px solid #E4E2DA;` : ''}font:500 15px/1.5 ${FONT};color:${G};vertical-align:top">${v}</td></tr>`).join('')}
</table>`
    case 'code':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px"><tr>
${b.items.map(([k, v], i) => `<td style="${i ? 'padding-left:8px;' : ''}width:${100 / b.items.length}%"><div style="background:${i === 0 ? G : K};border-radius:16px;padding:16px 18px">
<div style="font:600 11px/1.4 ${FONT};letter-spacing:.12em;text-transform:uppercase;color:${i === 0 ? AL : '#C9D6FF'}">${esc(k)}</div>
<div style="font:700 20px/1.3 ${FONT};letter-spacing:.02em;color:#FFFFFF;font-variant-numeric:tabular-nums;white-space:nowrap">${esc(v)}</div></div></td>`).join('')}
</tr></table>`
    case 'btn':
      return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 8px"><tr><td style="border-radius:999px;background:${b.tone === 'blue' ? K : G}">
<a href="${esc(b.href)}" style="display:inline-block;padding:15px 28px;font:600 16px/1 ${FONT};color:#FFFFFF;text-decoration:none;border-radius:999px">${esc(b.label)} &rarr;</a></td></tr></table>`
    case 'steps':
      return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 20px">
${b.items.map((s, i) => `<tr><td style="width:40px;padding:6px 0;vertical-align:top"><div style="width:28px;height:28px;border-radius:50%;background:${K};color:#fff;font:700 14px/28px ${FONT};text-align:center">${i + 1}</div></td><td style="padding:8px 0;font:400 15px/1.5 ${FONT};color:${G}">${s}</td></tr>`).join('')}
</table>`
  }
}

const FOOT: Record<Lang, { auto: string; site: string; tagline: string }> = {
  pl: { auto: 'Wiadomość wysłana automatycznie. Możesz na nią odpowiedzieć.', site: 'maksikon.pl', tagline: 'Naprawy i montaż z dojazdem.' },
  en: { auto: 'This message was sent automatically. You can reply to it.', site: 'maksikon.pl/en', tagline: 'Repairs and installation at your door.' },
  ru: { auto: 'Письмо отправлено автоматически. На него можно ответить.', site: 'maksikon.pl/ru', tagline: 'Ремонт и монтаж с выездом.' },
}

function layout(lang: Lang, ctx: Ctx, o: { preheader: string; eyebrow: string; title: string; blocks: Block[]; urgent?: boolean }) {
  const f = FOOT[lang]
  const c = ctx.company
  const contact = [ctx.phone && `<a href="tel:${esc(ctx.phone.replace(/\s/g, ''))}" style="color:${G};text-decoration:none">${esc(ctx.phone)}</a>`, ctx.email && `<a href="mailto:${esc(ctx.email)}" style="color:${G};text-decoration:none">${esc(ctx.email)}</a>`].filter(Boolean).join(' · ')
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(o.title)}</title></head>
<body style="margin:0;padding:0;background:${P};-webkit-font-smoothing:antialiased">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(o.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${P}"><tr><td align="center" style="padding:28px 14px 40px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px">
<tr><td style="padding:0 6px 18px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td><a href="${SITE_URL}" style="text-decoration:none"><img src="${SITE_URL}/email/logo.png" width="168" alt="MAKSIKON" style="display:block;border:0;height:auto;font:700 24px ${FONT};color:${K}"></a></td>
<td align="right" style="font:600 10px/1.4 ${FONT};letter-spacing:.16em;text-transform:uppercase;color:${MUTED}">Naprawy / Montaż<br>Serwis domowy</td></tr></table></td></tr>
<tr><td style="background:#FFFFFF;border-radius:24px;padding:34px 30px 30px">
<div style="font:800 15px/1 ${FONT};letter-spacing:-.02em;color:${K};margin-bottom:18px">//////</div>
${o.urgent ? `<div style="display:inline-block;margin:0 0 12px;padding:6px 12px;border-radius:999px;background:#FFE9E6;color:#B42318;font:700 12px/1 ${FONT};letter-spacing:.08em;text-transform:uppercase">Pilne</div>` : ''}
<div style="font:600 12px/1.4 ${FONT};letter-spacing:.14em;text-transform:uppercase;color:${K};margin-bottom:8px">${esc(o.eyebrow)}</div>
<h1 style="margin:0 0 18px;font:700 28px/1.2 ${FONT};letter-spacing:-.02em;color:${G}">${esc(o.title)}</h1>
${o.blocks.map(block).join('\n')}
</td></tr>
<tr><td style="padding:22px 10px 0;font:400 12px/1.7 ${FONT};color:${MUTED}">
<div style="font:600 13px/1.5 ${FONT};color:${G}">${esc(f.tagline)}</div>
${contact ? `<div>${contact}</div>` : ''}
<div>${esc(c.name)}, ${esc(c.street)}, ${esc(c.postal)} ${esc(c.city)} · NIP ${esc(c.nip)} · REGON ${esc(c.regon)}</div>
<div><a href="${SITE_URL}${lang === 'pl' ? '' : '/' + lang}" style="color:${K};text-decoration:none">${f.site}</a> · ${esc(f.auto)}</div>
</td></tr></table></td></tr></table></body></html>`
}

// ───────────────────────── strings ─────────────────────────
type L3<T> = Record<Lang, T>
const W = {
  number: { pl: 'Numer zgłoszenia', en: 'Request number', ru: 'Номер заявки' },
  service: { pl: 'Cena usługi', en: 'Service price', ru: 'Цена услуги' },
  order: { pl: 'Zobacz swoje zlecenie', en: 'View your order', ru: 'Открыть заказ' },
  total: { pl: 'Do zapłaty', en: 'Total', ru: 'Итого' },
  desc: { pl: 'Opis', en: 'Description', ru: 'Описание' },
  estimate: { pl: 'Szacunkowa cena', en: 'Estimated price', ru: 'Ориентировочная цена' },
  price: { pl: 'Uzgodniona cena', en: 'Agreed price', ru: 'Согласованная цена' },
  when: { pl: 'Termin', en: 'Date & time', ru: 'Дата и время' },
  master: { pl: 'Fachowiec', en: 'Technician', ru: 'Мастер' },
  address: { pl: 'Adres', en: 'Address', ru: 'Адрес' },
  client: { pl: 'Klient', en: 'Client', ru: 'Клиент' },
  phone: { pl: 'Telefon', en: 'Phone', ru: 'Телефон' },
  status: { pl: 'Zobacz swoje zlecenie', en: 'View your order', ru: 'Открыть заказ' },
  panel: { pl: 'Otwórz panel', en: 'Open the panel', ru: 'Открыть панель' },
  reason: { pl: 'Powód', en: 'Reason', ru: 'Причина' },
  hello: { pl: 'Dzień dobry', en: 'Hello', ru: 'Здравствуйте' },
} satisfies Record<string, L3<string>>

const hi = (lang: Lang, name?: string) => `${W.hello[lang]}${name ? ' ' + esc(String(name).split(' ')[0]) : ''},`
const range = (d: D) => d.price != null ? fmtMoney(d.price)
  : d.estimate_low != null && d.estimate_high != null ? (d.estimate_low === d.estimate_high ? fmtMoney(d.estimate_low) : `${fmtMoney(d.estimate_low)} – ${fmtMoney(d.estimate_high)}`) : '—'

/** small print: what the service price covers and what may be added */
function terms(d: D, l: Lang) {
  const t = d.terms
  if (!t) return ''
  const step = Number(t.step_min ?? 60), stepPrice = fmtMoney(Math.round(Number(t.hourly_rate) * step / 60))
  const per = step === 60 ? { pl: 'każda kolejna rozpoczęta godzina', en: 'each additional started hour', ru: 'каждый следующий начатый час' }[l]
    : { pl: `każde kolejne rozpoczęte ${step} min`, en: `each additional started ${step} min`, ru: `каждые следующие начатые ${step} мин` }[l]
  return {
    pl: `Cena usługi obejmuje do ${t.included_min} min pracy; ${per}: +${stepPrice}. Dojazd: do ${fmtMoney(t.travel_max)}. Jeśli fachowiec musi pojechać po materiały: +${fmtMoney(t.trip_fee)} (materiały opłaca klient).`,
    en: `The service price covers up to ${t.included_min} min of work; ${per}: +${stepPrice}. Travel: up to ${fmtMoney(t.travel_max)}. If the technician has to go for materials: +${fmtMoney(t.trip_fee)} (materials are paid by the client).`,
    ru: `Цена услуги включает до ${t.included_min} мин работы; ${per}: +${stepPrice}. Выезд: до ${fmtMoney(t.travel_max)}. Если мастеру нужно съездить за материалами: +${fmtMoney(t.trip_fee)} (материалы оплачивает клиент).`,
  }[l]
}
function breakdownRows(d: D, l: Lang): [string, string][] {
  const b = d.breakdown
  if (!b) return []
  const L = {
    base: { pl: 'Usługa', en: 'Service', ru: 'Услуга' }, travel: { pl: 'Dojazd', en: 'Travel', ru: 'Выезд' },
    trip: { pl: 'Wyjazd po materiały', en: 'Trip for materials', ru: 'Поездка за материалами' },
    over: { pl: 'Dodatkowy czas', en: 'Extra time', ru: 'Дополнительное время' }, worked: { pl: 'Czas pracy', en: 'Working time', ru: 'Время работы' },
  }
  const rows: [string, string][] = [[L.base[l], fmtMoney(b.base)], [L.travel[l], fmtMoney(b.travel)]]
  if (Number(b.trip) > 0) rows.push([L.trip[l], fmtMoney(b.trip)])
  rows.push([L.worked[l], `${b.worked_min} min`])
  if (Number(b.overtime) > 0) rows.push([L.over[l], `${fmtMoney(b.overtime)} (${b.extra_min} min)`])
  rows.push([W.total[l], `<b>${fmtMoney(b.total)}</b>`])
  return rows
}
const addr = (d: D) => esc([d.address, d.district].filter(Boolean).join(', ')) || '—'
const masterLine = (d: D, lang: Lang) => d.master_name ? esc(d.master_name) + (d.master_title?.[lang] ? ` · ${esc(d.master_title[lang])}` : '') : '—'

type Tpl = (d: D, lang: Lang, ctx: Ctx) => { subject: string; preheader: string; eyebrow: string; title: string; blocks: Block[]; urgent?: boolean }

const T: Record<string, Tpl> = {
  // ── client ──
  client_received: (d, l) => ({
    subject: { pl: `Zgłoszenie ${d.number} przyjęte`, en: `Request ${d.number} received`, ru: `Заявка ${d.number} принята` }[l],
    preheader: { pl: 'Oddzwonimy, aby ustalić szczegóły. Link do zlecenia w środku.', en: "We'll call you to arrange the details. Your order link is inside.", ru: 'Мы перезвоним, чтобы всё согласовать. Ссылка на заказ внутри.' }[l],
    eyebrow: { pl: 'Zgłoszenie przyjęte', en: 'Request received', ru: 'Заявка принята' }[l],
    title: { pl: 'Dziękujemy! Mamy Twoje zgłoszenie', en: 'Thank you! We have your request', ru: 'Спасибо! Мы получили вашу заявку' }[l],
    urgent: d.urgent,
    blocks: [
      { t: 'p', html: `${hi(l, d.client_name)} ${{ pl: 'nasz konsultant zadzwoni do Ciebie, żeby ustalić adres i termin wizyty fachowca.', en: 'our consultant will call you to agree the address and time of the visit.', ru: 'наш консультант позвонит вам, чтобы согласовать адрес и время визита мастера.' }[l]}` },
      { t: 'code', items: [[W.number[l], d.number]] },
      { t: 'rows', rows: [[W.desc[l], esc(d.description)], [W.service[l], range(d)], [W.phone[l], esc(d.phone)]] },
      { t: 'btn', href: orderUrl(l, d), label: W.order[l], tone: 'blue' },
      { t: 'note', html: `${{ pl: 'Pod tym linkiem zobaczysz na żywo, co dzieje się ze zleceniem: termin, fachowca, cenę i zdjęcia po wykonaniu pracy. Nie przekazuj go innym osobom.', en: 'Use this link to follow your order live: time, technician, price and photos after the job. Do not share it.', ru: 'По этой ссылке вы в реальном времени видите, что происходит с заказом: время, мастера, цену и фото после работы. Не пересылайте её другим.' }[l]}<br><br>${terms(d, l)}` },
    ],
  }),
  client_link: (d, l) => ({
    subject: { pl: `Link do zlecenia ${d.number}`, en: `Link to your order ${d.number}`, ru: `Ссылка на заказ ${d.number}` }[l],
    preheader: { pl: 'Kliknij, aby zobaczyć swoje zlecenie.', en: 'Click to view your order.', ru: 'Нажмите, чтобы открыть заказ.' }[l],
    eyebrow: { pl: 'Twoje zlecenie', en: 'Your order', ru: 'Ваш заказ' }[l],
    title: { pl: 'Oto link do Twojego zlecenia', en: 'Here is the link to your order', ru: 'Вот ссылка на ваш заказ' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.client_name)} ${{ pl: 'na prośbę ze strony wysyłamy ponownie link do zlecenia:', en: 'as requested on our website, here is your order link again:', ru: 'по запросу с сайта повторно отправляем ссылку на заказ:' }[l]}` },
      { t: 'code', items: [[W.number[l], d.number]] },
      { t: 'btn', href: orderUrl(l, d), label: W.order[l], tone: 'blue' },
      { t: 'note', html: { pl: 'Jeśli to nie Ty prosiłeś o link — zignoruj tę wiadomość.', en: 'If you did not ask for this link, ignore this e-mail.', ru: 'Если вы не запрашивали ссылку — просто проигнорируйте письмо.' }[l] },
    ],
  }),
  client_scheduled: (d, l) => ({
    subject: { pl: `Wizyta umówiona — ${d.number}`, en: `Visit booked — ${d.number}`, ru: `Визит назначен — ${d.number}` }[l],
    preheader: fmtDate(d.scheduled_at, l),
    eyebrow: { pl: 'Termin potwierdzony', en: 'Visit confirmed', ru: 'Визит подтверждён' }[l],
    title: { pl: 'Fachowiec przyjedzie do Ciebie', en: 'A technician is coming to you', ru: 'Мастер приедет к вам' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.client_name)} ${{ pl: 'potwierdzamy szczegóły wizyty:', en: 'here are the details of your visit:', ru: 'подтверждаем детали визита:' }[l]}` },
      { t: 'rows', rows: [[W.when[l], fmtDate(d.scheduled_at, l)], [W.master[l], masterLine(d, l)], [W.address[l], addr(d)], [W.service[l], range(d) + (d.price_note ? ` · ${esc(d.price_note)}` : '')], [W.number[l], esc(d.number)]] },
      { t: 'btn', href: orderUrl(l, d), label: W.order[l], tone: 'blue' },
      { t: 'note', html: `${{ pl: 'Jeśli termin Ci nie pasuje, odpisz na tę wiadomość albo anuluj zlecenie pod linkiem powyżej.', en: 'If the time does not suit you, reply to this e-mail or cancel the order using the link above.', ru: 'Если время не подходит, ответьте на это письмо или отмените заказ по ссылке выше.' }[l]}<br><br>${terms(d, l)}` },
    ],
  }),
  client_rescheduled: (d, l, c) => {
    const b = T.client_scheduled(d, l, c)
    return { ...b, subject: { pl: `Zmiana terminu wizyty — ${d.number}`, en: `Visit rescheduled — ${d.number}`, ru: `Время визита изменено — ${d.number}` }[l], eyebrow: { pl: 'Nowy termin', en: 'New time', ru: 'Новое время' }[l], title: { pl: 'Zmieniliśmy termin wizyty', en: 'We have changed your visit time', ru: 'Мы изменили время визита' }[l] }
  },
  client_en_route: (d, l) => ({
    subject: { pl: `Fachowiec jest w drodze — ${d.number}`, en: `Your technician is on the way — ${d.number}`, ru: `Мастер уже едет — ${d.number}` }[l],
    preheader: d.master_name ?? '',
    eyebrow: { pl: 'W drodze', en: 'On the way', ru: 'В пути' }[l],
    title: { pl: 'Fachowiec właśnie wyjechał', en: 'Your technician has just left', ru: 'Мастер выехал к вам' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.client_name)} ${{ pl: `${esc(d.master_name ?? 'nasz fachowiec')} jedzie pod adres:`, en: `${esc(d.master_name ?? 'our technician')} is heading to:`, ru: `${esc(d.master_name ?? 'наш мастер')} едет по адресу:` }[l]}` },
      { t: 'rows', rows: [[W.address[l], addr(d)], [W.when[l], fmtDate(d.scheduled_at, l)], [W.number[l], esc(d.number)]] },
      { t: 'btn', href: orderUrl(l, d), label: W.order[l], tone: 'blue' },
    ],
  }),
  client_done: (d, l) => ({
    subject: { pl: `Zlecenie ${d.number} zakończone — dziękujemy`, en: `Job ${d.number} completed — thank you`, ru: `Заказ ${d.number} выполнен — спасибо` }[l],
    preheader: { pl: 'Dziękujemy za zaufanie.', en: 'Thank you for your trust.', ru: 'Спасибо за доверие.' }[l],
    eyebrow: { pl: 'Gotowe', en: 'Done', ru: 'Готово' }[l],
    title: { pl: 'Dziękujemy za skorzystanie z Maksikon', en: 'Thank you for choosing Maksikon', ru: 'Спасибо, что выбрали Maksikon' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.client_name)} ${{ pl: 'zlecenie zostało zakończone. Jeśli cokolwiek budzi wątpliwości, po prostu odpisz na tę wiadomość — zajmiemy się tym.', en: 'the job is complete. If anything is not right, just reply to this e-mail and we will take care of it.', ru: 'заказ выполнен. Если что-то не так, просто ответьте на это письмо — мы всё решим.' }[l]}` },
      { t: 'rows', rows: [[W.number[l], esc(d.number)], [W.master[l], masterLine(d, l)], ...breakdownRows(d, l)] },
      { t: 'btn', href: orderUrl(l, d), label: { pl: 'Zobacz zdjęcia i oceń fachowca ★', en: 'See photos and rate the technician ★', ru: 'Фото работы и оценка мастера ★' }[l], tone: 'blue' },
      { t: 'note', html: { pl: 'Zapisz nasz kontakt — przyda się przy kolejnej usterce.', en: 'Save our contact — it will come in handy next time.', ru: 'Сохраните наш контакт — пригодится в следующий раз.' }[l] },
    ],
  }),
  client_review_request: (d, l) => ({
    subject: { pl: `Jak oceniasz wizytę fachowca? (${d.number})`, en: `How was your visit? (${d.number})`, ru: `Как вам работа мастера? (${d.number})` }[l],
    preheader: { pl: 'To zajmie 10 sekund.', en: 'It takes 10 seconds.', ru: 'Это займёт 10 секунд.' }[l],
    eyebrow: { pl: 'Twoja opinia', en: 'Your feedback', ru: 'Ваш отзыв' }[l],
    title: { pl: 'Oceń fachowca', en: 'Rate your technician', ru: 'Оцените мастера' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.client_name)} ${{ pl: `jak oceniasz pracę: ${esc(d.master_name ?? '')}? Twoja ocena pomaga innym wybrać dobrego fachowca.`, en: `how would you rate ${esc(d.master_name ?? 'the technician')}? Your rating helps others choose.`, ru: `как вы оцениваете работу: ${esc(d.master_name ?? '')}? Ваша оценка помогает другим.` }[l]}` },
      { t: 'btn', href: d.review_url ?? orderUrl(l, d), label: { pl: 'Wystaw ocenę ★★★★★', en: 'Leave a rating ★★★★★', ru: 'Поставить оценку ★★★★★' }[l], tone: 'blue' },
    ],
  }),
  client_cancelled: (d, l) => ({
    subject: { pl: `Zgłoszenie ${d.number} anulowane`, en: `Request ${d.number} cancelled`, ru: `Заявка ${d.number} отменена` }[l],
    preheader: d.cancel_reason ?? '',
    eyebrow: { pl: 'Anulowane', en: 'Cancelled', ru: 'Отменено' }[l],
    title: { pl: 'Zgłoszenie zostało anulowane', en: 'Your request has been cancelled', ru: 'Заявка отменена' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.client_name)} ${{ pl: 'zgłoszenie zostało anulowane. Jeśli to pomyłka albo potrzebujesz pomocy w innym terminie — wyślij nowe zgłoszenie lub odpisz na tę wiadomość.', en: 'your request has been cancelled. If this is a mistake or you need help another time, send a new request or reply to this e-mail.', ru: 'заявка отменена. Если это ошибка или нужна помощь в другое время — отправьте новую заявку или ответьте на это письмо.' }[l]}` },
      { t: 'rows', rows: [[W.number[l], esc(d.number)], [W.desc[l], esc(d.description)]] },
      { t: 'btn', href: sitePath(l, '/'), label: { pl: 'Nowe zgłoszenie', en: 'New request', ru: 'Новая заявка' }[l] },
    ],
  }),
  client_reminder: (d, l) => ({
    subject: { pl: `Przypomnienie: jutro wizyta fachowca (${d.number})`, en: `Reminder: technician visit tomorrow (${d.number})`, ru: `Напоминание: завтра визит мастера (${d.number})` }[l],
    preheader: fmtDate(d.scheduled_at, l),
    eyebrow: { pl: 'Przypomnienie', en: 'Reminder', ru: 'Напоминание' }[l],
    title: { pl: 'Jutro przyjedzie fachowiec', en: 'Your technician comes tomorrow', ru: 'Завтра приедет мастер' }[l],
    blocks: [
      { t: 'rows', rows: [[W.when[l], fmtDate(d.scheduled_at, l)], [W.master[l], masterLine(d, l)], [W.address[l], addr(d)], [W.service[l], range(d)]] },
      { t: 'btn', href: orderUrl(l, d), label: W.order[l], tone: 'blue' },
      { t: 'note', html: terms(d, l) },
    ],
  }),
  // ── master / staff ──
  master_welcome: (d, l) => ({
    subject: { pl: 'Witaj w zespole Maksikon — ustaw hasło', en: 'Welcome to Maksikon — set your password', ru: 'Добро пожаловать в Maksikon — задайте пароль' }[l],
    preheader: { pl: 'Twoje konto w panelu fachowca jest gotowe.', en: 'Your technician account is ready.', ru: 'Ваш аккаунт мастера готов.' }[l],
    eyebrow: { pl: 'Konto fachowca', en: 'Technician account', ru: 'Аккаунт мастера' }[l],
    title: { pl: 'Witaj w zespole!', en: 'Welcome to the team!', ru: 'Добро пожаловать в команду!' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.name)} ${{ pl: 'założyliśmy Ci konto w panelu Maksikon. Najpierw ustaw hasło, a potem przejdź 3 krótkie kroki weryfikacji:', en: 'we have created your Maksikon panel account. First set your password, then complete 3 short verification steps:', ru: 'мы создали вам аккаунт в панели Maksikon. Сначала задайте пароль, затем пройдите 3 коротких шага проверки:' }[l]}` },
      { t: 'steps', items: { pl: ['Prześlij podpisaną umowę', 'Ustaw swój pierwszy grafik', 'Dodaj zdjęcie profilowe'], en: ['Upload the signed contract', 'Set your first weekly schedule', 'Add a profile photo'], ru: ['Загрузите подписанный договор', 'Заполните первый график', 'Добавьте фото профиля'] }[l] },
      { t: 'btn', href: d.link ?? PANEL_URL, label: { pl: 'Ustaw hasło', en: 'Set password', ru: 'Задать пароль' }[l], tone: 'blue' },
      { t: 'note', html: `${{ pl: 'Login', en: 'Login', ru: 'Логин' }[l]}: <b>${esc(d.email)}</b> · ${{ pl: 'Link jest ważny 24 godziny. Panel:', en: 'The link is valid for 24 hours. Panel:', ru: 'Ссылка действует 24 часа. Панель:' }[l]} <a href="${PANEL_URL}" style="color:${K}">work.maksikon.pl</a>` },
    ],
  }),
  staff_welcome: (d, l) => ({
    subject: { pl: 'Dostęp do panelu Maksikon', en: 'Access to the Maksikon panel', ru: 'Доступ к панели Maksikon' }[l],
    preheader: { pl: 'Ustaw hasło, aby się zalogować.', en: 'Set a password to sign in.', ru: 'Задайте пароль для входа.' }[l],
    eyebrow: { pl: 'Nowe konto', en: 'New account', ru: 'Новый аккаунт' }[l],
    title: { pl: 'Masz dostęp do panelu', en: 'You have access to the panel', ru: 'У вас есть доступ к панели' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.name)} ${{ pl: `założyliśmy Ci konto (${esc(d.role_label ?? '')}) w panelu Maksikon.`, en: `we have created your account (${esc(d.role_label ?? '')}) in the Maksikon panel.`, ru: `мы создали вам аккаунт (${esc(d.role_label ?? '')}) в панели Maksikon.` }[l]}` },
      { t: 'btn', href: d.link ?? PANEL_URL, label: { pl: 'Ustaw hasło', en: 'Set password', ru: 'Задать пароль' }[l], tone: 'blue' },
      { t: 'note', html: `Login: <b>${esc(d.email)}</b> · <a href="${PANEL_URL}" style="color:${K}">work.maksikon.pl</a>` },
    ],
  }),
  password_reset: (d, l) => ({
    subject: { pl: 'Ustaw nowe hasło — Maksikon', en: 'Set a new password — Maksikon', ru: 'Новый пароль — Maksikon' }[l],
    preheader: { pl: 'Link jest ważny 24 godziny.', en: 'The link is valid for 24 hours.', ru: 'Ссылка действует 24 часа.' }[l],
    eyebrow: { pl: 'Hasło', en: 'Password', ru: 'Пароль' }[l],
    title: { pl: 'Ustaw nowe hasło', en: 'Set a new password', ru: 'Задайте новый пароль' }[l],
    blocks: [
      { t: 'p', html: { pl: 'Otrzymaliśmy prośbę o zmianę hasła do panelu Maksikon. Kliknij przycisk, aby ustawić nowe hasło.', en: 'We received a request to change your Maksikon panel password. Click the button to set a new one.', ru: 'Мы получили запрос на смену пароля в панели Maksikon. Нажмите кнопку, чтобы задать новый.' }[l] },
      { t: 'btn', href: d.link, label: { pl: 'Ustaw nowe hasło', en: 'Set new password', ru: 'Задать новый пароль' }[l], tone: 'blue' },
      { t: 'note', html: { pl: 'Jeśli to nie Ty — zignoruj tę wiadomość, hasło się nie zmieni.', en: 'If this was not you, ignore this e-mail — your password stays the same.', ru: 'Если это были не вы — просто проигнорируйте письмо, пароль не изменится.' }[l] },
    ],
  }),
  master_assigned: (d, l) => ({
    subject: { pl: `Nowe zlecenie ${d.number} — ${fmtDate(d.scheduled_at, l)}`, en: `New job ${d.number} — ${fmtDate(d.scheduled_at, l)}`, ru: `Новый заказ ${d.number} — ${fmtDate(d.scheduled_at, l)}` }[l],
    preheader: addr(d).replace(/<[^>]+>/g, ''),
    eyebrow: { pl: 'Nowe zlecenie', en: 'New job', ru: 'Новый заказ' }[l],
    title: { pl: 'Masz nowe zlecenie', en: 'You have a new job', ru: 'У вас новый заказ' }[l],
    urgent: d.urgent,
    blocks: [
      { t: 'rows', rows: [[W.when[l], fmtDate(d.scheduled_at, l)], [W.address[l], addr(d)], [W.desc[l], esc(d.description)], [W.client[l], esc(d.client_name ?? '—')], [W.phone[l], d.phone ? `<a href="tel:${esc(d.phone)}" style="color:${K};text-decoration:none">${esc(d.phone)}</a>` : '—'], [W.service[l], range(d) + (d.price_note ? ` · ${esc(d.price_note)}` : '')], [W.number[l], esc(d.number)]] },
      { t: 'btn', href: PANEL_URL, label: W.panel[l] },
    ],
  }),
  master_rescheduled: (d, l, c) => {
    const b = T.master_assigned(d, l, c)
    return { ...b, subject: { pl: `Zmiana terminu: ${d.number}`, en: `Time changed: ${d.number}`, ru: `Изменение времени: ${d.number}` }[l], eyebrow: { pl: 'Zmiana terminu', en: 'Rescheduled', ru: 'Перенос' }[l], title: { pl: 'Nowy termin zlecenia', en: 'New time for your job', ru: 'Новое время заказа' }[l] }
  },
  master_unassigned: (d, l) => ({
    subject: { pl: `Zlecenie ${d.number} przekazane innemu fachowcowi`, en: `Job ${d.number} reassigned`, ru: `Заказ ${d.number} передан другому мастеру` }[l],
    preheader: d.number,
    eyebrow: { pl: 'Zmiana', en: 'Change', ru: 'Изменение' }[l],
    title: { pl: 'To zlecenie nie jest już Twoje', en: 'This job is no longer yours', ru: 'Этот заказ больше не ваш' }[l],
    blocks: [{ t: 'rows', rows: [[W.number[l], esc(d.number)], [W.address[l], addr(d)]] }, { t: 'note', html: { pl: 'Nie musisz nic robić. W razie pytań zadzwoń do biura.', en: 'No action needed. Call the office if you have questions.', ru: 'Ничего делать не нужно. Если есть вопросы — позвоните в офис.' }[l] }],
  }),
  master_cancelled: (d, l) => ({
    subject: { pl: `Zlecenie ${d.number} anulowane`, en: `Job ${d.number} cancelled`, ru: `Заказ ${d.number} отменён` }[l],
    preheader: d.number,
    eyebrow: { pl: 'Anulowane', en: 'Cancelled', ru: 'Отменено' }[l],
    title: { pl: 'Zlecenie zostało anulowane', en: 'The job was cancelled', ru: 'Заказ отменён' }[l],
    blocks: [{ t: 'rows', rows: [[W.number[l], esc(d.number)], [W.when[l], fmtDate(d.scheduled_at, l)], [W.address[l], addr(d)]] }, { t: 'note', html: { pl: 'Nie jedź pod ten adres.', en: 'Please do not go to this address.', ru: 'Не выезжайте по этому адресу.' }[l] }],
  }),
  master_reminder: (d, l) => ({
    subject: { pl: `Jutro: ${d.number}, ${fmtDate(d.scheduled_at, l)}`, en: `Tomorrow: ${d.number}, ${fmtDate(d.scheduled_at, l)}`, ru: `Завтра: ${d.number}, ${fmtDate(d.scheduled_at, l)}` }[l],
    preheader: addr(d).replace(/<[^>]+>/g, ''),
    eyebrow: { pl: 'Jutro', en: 'Tomorrow', ru: 'Завтра' }[l],
    title: { pl: 'Przypomnienie o wizycie', en: 'Visit reminder', ru: 'Напоминание о визите' }[l],
    blocks: [{ t: 'rows', rows: [[W.when[l], fmtDate(d.scheduled_at, l)], [W.address[l], addr(d)], [W.desc[l], esc(d.description)], [W.phone[l], esc(d.phone)]] }, { t: 'btn', href: PANEL_URL, label: W.panel[l] }],
  }),
  master_schedule_reminder: (d, l) => ({
    subject: { pl: `Uzupełnij grafik na tydzień od ${fmtDate(d.week_start, l, false)}`, en: `Fill in your schedule for the week of ${fmtDate(d.week_start, l, false)}`, ru: `Заполните график на неделю с ${fmtDate(d.week_start, l, false)}` }[l],
    preheader: { pl: 'Bez grafiku nie przydzielimy Ci zleceń.', en: 'Without a schedule we cannot assign you jobs.', ru: 'Без графика мы не сможем назначать вам заказы.' }[l],
    eyebrow: { pl: 'Środa = grafik', en: 'Wednesday = schedule', ru: 'Среда = график' }[l],
    title: { pl: 'Kiedy możesz pracować w przyszłym tygodniu?', en: 'When can you work next week?', ru: 'Когда вы можете работать на следующей неделе?' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.name)} ${{ pl: 'zaznacz w panelu dni i godziny pracy na przyszły tydzień (pon–niedz). Dopóki grafik nie jest uzupełniony, panel jest zablokowany.', en: 'mark your working days and hours for next week (Mon–Sun) in the panel. Until you do, the panel stays locked.', ru: 'отметьте в панели рабочие дни и часы на следующую неделю (пн–вс). Пока график не заполнен, панель заблокирована.' }[l]}` },
      { t: 'btn', href: PANEL_URL, label: { pl: 'Uzupełnij grafik', en: 'Fill in schedule', ru: 'Заполнить график' }[l], tone: 'blue' },
    ],
  }),
  master_contract_approved: (d, l) => ({
    subject: { pl: 'Umowa zaakceptowana', en: 'Contract approved', ru: 'Договор принят' }[l],
    preheader: { pl: 'Krok 1 z 3 gotowy.', en: 'Step 1 of 3 done.', ru: 'Шаг 1 из 3 выполнен.' }[l],
    eyebrow: { pl: 'Weryfikacja', en: 'Verification', ru: 'Проверка' }[l],
    title: { pl: 'Umowa zaakceptowana', en: 'Your contract is approved', ru: 'Ваш договор принят' }[l],
    blocks: [{ t: 'p', html: `${hi(l, d.name)} ${{ pl: 'sprawdziliśmy umowę — wszystko się zgadza. Dokończ pozostałe kroki w panelu.', en: 'we checked your contract — all good. Finish the remaining steps in the panel.', ru: 'мы проверили договор — всё в порядке. Завершите остальные шаги в панели.' }[l]}` }, { t: 'btn', href: PANEL_URL, label: W.panel[l] }],
  }),
  master_contract_rejected: (d, l) => ({
    subject: { pl: 'Umowa wymaga poprawki', en: 'Your contract needs a correction', ru: 'Договор нужно исправить' }[l],
    preheader: d.reason ?? '',
    eyebrow: { pl: 'Weryfikacja', en: 'Verification', ru: 'Проверка' }[l],
    title: { pl: 'Prześlij umowę jeszcze raz', en: 'Please upload the contract again', ru: 'Загрузите договор ещё раз' }[l],
    blocks: [{ t: 'p', html: `${hi(l, d.name)} ${{ pl: 'nie mogliśmy zaakceptować przesłanej umowy.', en: 'we could not accept the uploaded contract.', ru: 'мы не смогли принять загруженный договор.' }[l]}` }, { t: 'rows', rows: [[W.reason[l], esc(d.reason ?? '—')]] }, { t: 'btn', href: PANEL_URL, label: { pl: 'Prześlij ponownie', en: 'Upload again', ru: 'Загрузить снова' }[l], tone: 'blue' }],
  }),
  master_verified: (d, l) => ({
    subject: { pl: 'Konto zweryfikowane — możesz przyjmować zlecenia', en: 'Account verified — you can take jobs', ru: 'Аккаунт подтверждён — можно брать заказы' }[l],
    preheader: { pl: 'Witamy na pokładzie!', en: 'Welcome aboard!', ru: 'Добро пожаловать!' }[l],
    eyebrow: { pl: 'Gotowe', en: 'Done', ru: 'Готово' }[l],
    title: { pl: 'Twoje konto jest zweryfikowane', en: 'Your account is verified', ru: 'Ваш аккаунт подтверждён' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.name)} ${{ pl: 'od teraz biuro może przydzielać Ci zlecenia. Pamiętaj: w każdą środę uzupełniasz grafik na kolejny tydzień.', en: 'from now on the office can assign jobs to you. Remember: every Wednesday you fill in next week\'s schedule.', ru: 'теперь офис может назначать вам заказы. Помните: каждую среду заполняйте график на следующую неделю.' }[l]}` },
      { t: 'btn', href: PANEL_URL, label: W.panel[l], tone: 'blue' },
    ],
  }),
  account_deleted: (d, l) => ({
    subject: { pl: 'Twoje konto w Maksikon zostało usunięte', en: 'Your Maksikon account has been deleted', ru: 'Ваш аккаунт в Maksikon удалён' }[l],
    preheader: { pl: 'Dostęp do panelu został zamknięty.', en: 'Access to the panel has been closed.', ru: 'Доступ к панели закрыт.' }[l],
    eyebrow: { pl: 'Konto', en: 'Account', ru: 'Аккаунт' }[l],
    title: { pl: 'Konto zostało usunięte', en: 'Your account has been deleted', ru: 'Аккаунт удалён' }[l],
    blocks: [
      { t: 'p', html: `${hi(l, d.name)} ${{ pl: `informujemy, że Twoje konto (${esc(d.email)}) w panelu Maksikon zostało usunięte. Nie możesz się już zalogować na work.maksikon.pl.`, en: `your Maksikon panel account (${esc(d.email)}) has been deleted. You can no longer sign in at work.maksikon.pl.`, ru: `сообщаем, что ваш аккаунт (${esc(d.email)}) в панели Maksikon удалён. Войти на work.maksikon.pl больше нельзя.` }[l]}` },
      { t: 'note', html: { pl: 'Jeśli uważasz, że to pomyłka — odpisz na tę wiadomość.', en: 'If you think this is a mistake, reply to this e-mail.', ru: 'Если вы считаете, что это ошибка, — ответьте на это письмо.' }[l] },
    ],
  }),
  candidate_received: (d, l) => ({
    subject: { pl: 'Dziękujemy za zgłoszenie do Maksikon', en: 'Thank you for applying to Maksikon', ru: 'Спасибо за отклик в Maksikon' }[l],
    preheader: { pl: 'Odezwiemy się wkrótce.', en: 'We will be in touch soon.', ru: 'Скоро свяжемся.' }[l],
    eyebrow: { pl: 'Rekrutacja', en: 'Recruitment', ru: 'Набор мастеров' }[l],
    title: { pl: 'Mamy Twoje zgłoszenie', en: 'We have your application', ru: 'Мы получили вашу анкету' }[l],
    blocks: [{ t: 'p', html: `${hi(l, d.name)} ${{ pl: 'dziękujemy za zainteresowanie współpracą. Przejrzymy zgłoszenie i zadzwonimy, żeby porozmawiać o szczegółach.', en: 'thank you for your interest. We will review your application and call you to talk about the details.', ru: 'спасибо за интерес к сотрудничеству. Мы рассмотрим анкету и позвоним, чтобы обсудить детали.' }[l]}` }],
  }),
  // ── office (PL) ──
  office_new_ticket: (d) => ({
    subject: `${d.urgent ? '🔴 PILNE · ' : ''}Nowe zgłoszenie ${d.number}`,
    preheader: String(d.description ?? '').slice(0, 90),
    eyebrow: 'Nowe zgłoszenie', title: `${d.number}`, urgent: d.urgent,
    blocks: [{ t: 'rows', rows: [['Opis', esc(d.description)], ['Telefon', d.phone ? `<a href="tel:${esc(d.phone)}" style="color:${K}">${esc(d.phone)}</a>` : '—'], ['E-mail', esc(d.email ?? '—')], ['Klient', esc(d.client_name ?? '—')], ['Adres', addr(d)], ['Cena usługi (AI)', range(d)]] }, { t: 'btn', href: PANEL_URL, label: 'Otwórz w panelu', tone: 'blue' }],
  }),
  office_ticket_cancelled: (d) => ({
    subject: `Klient anulował ${d.number}`, preheader: d.description ?? '', eyebrow: 'Anulowane przez klienta', title: `${d.number}`,
    blocks: [{ t: 'rows', rows: [['Opis', esc(d.description)], ['Telefon', esc(d.phone)], ['Termin', fmtDate(d.scheduled_at, 'pl')], ['Fachowiec', esc(d.master_name ?? '—')]] }, { t: 'btn', href: PANEL_URL, label: 'Otwórz panel' }],
  }),
  office_new_application: (d) => ({
    subject: `Nowa kandydatura: ${d.name}`, preheader: (d.trades ?? []).join(', '), eyebrow: 'Rekrutacja', title: `${d.name}`,
    blocks: [{ t: 'rows', rows: [['Telefon', esc(d.phone)], ['E-mail', esc(d.email)], ['Specjalizacje', esc((d.trades ?? []).join(', ') || '—')]] }, { t: 'btn', href: PANEL_URL, label: 'Zobacz w panelu' }],
  }),
  office_contract_uploaded: (d) => ({
    subject: `Umowa do sprawdzenia: ${d.name}`, preheader: 'Fachowiec przesłał podpisaną umowę.', eyebrow: 'Weryfikacja', title: 'Nowa umowa do sprawdzenia',
    blocks: [{ t: 'p', html: `${esc(d.name)} przesłał(a) podpisaną umowę. Sprawdź i zaakceptuj albo odrzuć z podaniem powodu.` }, { t: 'btn', href: PANEL_URL, label: 'Sprawdź umowę', tone: 'blue' }],
  }),
}

export const TEMPLATES = Object.keys(T)

export function render(template: string, langIn: string, data: D, ctx: Ctx) {
  const lang = (['pl', 'en', 'ru'].includes(langIn) ? langIn : 'pl') as Lang
  const tpl = T[template]
  if (!tpl) throw new Error(`unknown template ${template}`)
  const o = tpl(data, template.startsWith('office_') ? 'pl' : lang, ctx)
  const html = layout(template.startsWith('office_') ? 'pl' : lang, ctx, o)
  const text = html.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<br\s*\/?>/g, '\n').replace(/<\/(p|div|tr|h1)>/g, '\n')
    .replace(/<a [^>]*href="([^"]+)"[^>]*>([^<]*)<\/a>/g, '$2 ($1)').replace(/<[^>]+>/g, ' ')
    .replace(/&rarr;/g, '→').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/[ \t]+/g, ' ').replace(/\n\s+/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  return { subject: o.subject, html, text }
}

export const FROM = Deno.env.get('MAIL_FROM') ?? 'Maksikon <powiadomienia@maksikon.pl>'

export async function sendResend(to: string, subject: string, html: string, text: string, replyTo?: string | null) {
  const key = Deno.env.get('RESEND_API_KEY')
  if (!key) return { ok: false as const, skip: true, error: 'RESEND_API_KEY not set' }
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: [to], subject, html, text, ...(replyTo ? { reply_to: replyTo } : {}) }),
  })
  const body = await r.json().catch(() => ({}))
  if (!r.ok) return { ok: false as const, skip: false, error: `${r.status} ${JSON.stringify(body).slice(0, 300)}` }
  return { ok: true as const, id: body.id as string }
}

// sample data for "send test e-mails"
export const SAMPLE: D = {
  number: 'MK-2612-0042', token: '0123456789abcdef0123456789abcdef', price: 250,
  terms: { travel_max: 30, trip_fee: 70, trip_min: 70, included_min: 90, hourly_rate: 100, step_min: 60 },
  breakdown: { base: 250, travel: 30, trip: 70, worked_min: 185, extra_min: 25, overtime: 100, total: 450 }, description: 'Cieknie bateria w kuchni, kapie spod kranu.', phone: '+48 600 100 200',
  email: 'klient@example.com', client_name: 'Anna Kowalska', address: 'ul. Puławska 145/12', district: 'Mokotów',
  scheduled_at: new Date(Date.now() + 86400000).toISOString(), agreed_price: 280, price_note: 'z dojazdem', urgent: false,
  estimate_low: 250, estimate_high: 380, master_name: 'Piotr Nowak', master_title: { pl: 'Hydraulik', en: 'Plumber', ru: 'Сантехник' },
  name: 'Piotr Nowak', reason: 'Brak podpisu na ostatniej stronie.', week_start: new Date(Date.now() + 5 * 86400000).toISOString(),
  link: PANEL_URL + '/set-password', trades: ['hydraulik', 'zlota-raczka'], role_label: 'Manager', cancel_reason: 'Klient rozwiązał problem sam',
}
