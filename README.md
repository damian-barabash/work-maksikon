# Maksikon — panel operacyjny (`work.maksikon.pl`)

Panel dla biura (admin, manager) i fachowców (aplikacja mobilna PWA).
React 19 + Vite 7 + TypeScript, Supabase (Auth, Postgres + RLS, Storage, Realtime, Edge Functions), motion.

## Uruchomienie lokalne

```bash
npm ci
npm run dev        # http://localhost:5174
npm run build      # tsc + vite build + 404.html (SPA fallback) + .nojekyll
npm run preview
```

Konfiguracja Supabase (URL + klucz publishable) jest w `src/lib/supabase.ts` — klucz publishable jest publiczny z założenia,
bezpieczeństwo zapewnia RLS. **Nigdy** nie wpisuj klucza `service_role` do tego repo.

## Struktura

```
src/
  lib/        supabase, auth, i18n (PL/EN/RU), zapytania (react-query), realtime, czas (Europe/Warsaw), formatowanie, błędy
  ui/         przyciski, pola, Sheet (drawer/modal/bottom sheet), toasty, potwierdzenia, wykres, edytor grafiku, kadrowanie zdjęcia
  shell/      układ biura (rail + top nav / tab bar), menu użytkownika, status połączenia
  pages/      ekrany biura: Pulpit, Zlecenia (+drawer), Kalendarz, Fachowcy, Grafiki, Rekrutacja, Finanse, Cennik, Ustawienia, Profil
  master/     aplikacja fachowca: onboarding, blokada środowa, Dziś, Zlecenia, Zarobki, Grafik, rozliczenie
supabase/
  migrations/ schemat bazy (stosowane po kolei)
  functions/  Edge Functions: api (publiczne), users (konta), mailer (e-maile)
public/       ikony PWA, manifest, service worker, CNAME, robots.txt (noindex)
```

## Role

| Rola     | Widzi |
|----------|-------|
| admin    | wszystko: finanse, cennik, ustawienia, prowizje, konta |
| manager  | zlecenia, kalendarz, fachowcy (bez prowizji), grafiki, rekrutacja — **bez kwot i finansów** (wymuszone przez RLS) |
| master   | tylko swoje zlecenia, grafik, zarobki, profil |

## Deploy (GitHub Pages)

1. Repozytorium: `damian-barabash/work-maksikon`, gałąź `main`.
2. GitHub → Settings → Pages → **Source: GitHub Actions** (workflow `.github/workflows/deploy.yml` buduje i publikuje `dist/`).
3. Settings → Pages → Custom domain: `work.maksikon.pl` (plik `public/CNAME` już jest), po weryfikacji włącz **Enforce HTTPS**.

### DNS

U rejestratora domeny `maksikon.pl` dodaj rekord:

```
work   CNAME   damian-barabash.github.io.
```

### Supabase → Authentication → URL Configuration

- Site URL: `https://work.maksikon.pl`
- Redirect URLs: `https://work.maksikon.pl/**`, `http://localhost:5174/**`

Linki z e-maili (zaproszenie, reset hasła) prowadzą do `/set-password`.

## Konta

- **Nowy fachowiec / manager**: Panel → Fachowcy → „Dodaj fachowca” albo Ustawienia → Użytkownicy → „Nowe konto”
  (Edge Function `users`, tylko admin). Osoba dostaje e-mail z linkiem do ustawienia hasła.
- **Z kandydata**: Rekrutacja → kandydat → „Utwórz konto” (dane wypełnione z ankiety, status → zatrudniony).
- **Wyłączenie**: profil fachowca → Konto → „Wyłącz konto” (blokuje logowanie; historia zostaje).
- Pierwszy admin: utwórz użytkownika w Supabase Auth i ustaw `profiles.role = 'admin'` (SQL Editor).

## Migracje

Nowe zmiany bazy — zawsze **nowy** plik `supabase/migrations/<timestamp>_<nazwa>.sql`; nie edytuj zastosowanych plików.

## PWA i powiadomienia

Panel można dodać do ekranu telefonu. Powiadomienia (nowe zlecenie, zmiana terminu, anulowanie) działają na żywo przez
Supabase Realtime, gdy panel jest otwarty (także w tle karty). Powiadomienia przy całkowicie zamkniętej aplikacji wymagają
Web Push — poza zakresem tej wersji.
